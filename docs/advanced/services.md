---
title: 插件之间协作
description: 通过类型化 RPC 调用其他插件，或通过广播发布和订阅事件。
---

Core 既可在独立进程中运行插件，也可在同进程加载。插件之间通过两种机制协作：

| 方式 | 适用场景 | 特点 |
| --- | --- | --- |
| 类型化 RPC | 需要对方返回结果或流式进度 | 一问一答，强类型 Schema 校验；提供方未运行时调用失败 |
| 广播（PubSub） | 通知「发生了某事」 | 发后即忘，无订阅方也不报错 |

其他跨组件能力见 [AI 工具](tools.md) 与 [组件包管理](packages.md)。

## 类型化 RPC {#typed-rpc}

以天气插件提供查询、待办插件调用为例。

### 声明

将服务声明放在独立共享包，提供方与调用方共同导入：

```go title="alonabot-plugin-weather/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/rpc"

type QueryIn struct {
	City string `json:"city"`
}

type QueryOut struct {
	Summary string `json:"summary"`
}

var Query = rpc.JSON[QueryIn, QueryOut]("alonabot-plugin-weather/query")
```

目标格式为 `提供方插件 ID/服务名`（提供方登记自身服务时也可简写为 `/服务名`）。

- 输入输出须为包级具名非泛型类型，`alonabot build` 会提取并校验 JSON Schema。
- 不兼容修改字段时，为类型实现 `SchemaVersion() uint32` 并递增版本号（缺省为 `1`）：

```go
func (QueryIn) SchemaVersion() uint32 { return 2 }
```

- 已有 Protobuf 定义时，使用 `rpc.Proto` 声明，输入输出为具体的 `proto.Message` 指针类型：

```go title="alonabot-plugin-weather/api/proto.go"
package api

import (
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
	"google.golang.org/protobuf/types/known/emptypb"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

var Status = rpc.Proto[*emptypb.Empty, *wrapperspb.StringValue]("alonabot-plugin-weather/status")
```

### 提供 {#provide}

```go title="alonabot-plugin-weather/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-weather"})
	p.RPC(api.Query).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, in api.QueryIn) (api.QueryOut, error) {
			return api.QueryOut{Summary: "Sunny in " + in.City}, nil
		})
	return p
}
```

### 调用与容错

提供方未安装或未启用时，`Call` 返回 `errcode.Unavailable` 或 `errcode.NotFound`，调用方应优雅降级：

```go title="alonabot-plugin-todo/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	type WeatherArgs struct {
		City string `arg:"city"`
	}
	p.Command("weather").Handle(func(c *sdk.CommandContext, args WeatherArgs) error {
		out, err := api.Query.Call(c, api.QueryIn{City: args.City})
		if errcode.Of(err) == errcode.Unavailable || errcode.Of(err) == errcode.NotFound {
			return c.Reply("Weather service is unavailable.")
		}
		if err != nil {
			return err
		}
		return c.Reply(out.Summary)
	})
	return p
}
```

输入不满足 Schema 时提供方 Handler 不会执行，调用方收到 `errcode.InvalidArgument`；返回值不满足 Schema 时调用方收到 `errcode.Internal`。

### 访问控制与调用方身份

| `Permission(...)` | 允许调用方 |
| --- | --- |
| `caller.Self` | 仅 Core 与本插件（缺省） |
| `caller.ID("插件ID")` | 本插件与指定插件，`@agent` 表示当前 Agent |
| `caller.Any` | 所有已激活插件 |

用 `Or` 增加调用方，用 `And` 限制触发消息的用户。`Or` 的每个分支都要含调用方条件。

提供方 Handler 继承原消息的 `c.User()`、`c.Session()` 和 `c.ChatType()`（无入站事件时为 `message.ChatUnspecified`），用 `c.Caller()` 读取直接调用方插件 ID：

```go title="access.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ResetIn struct {
	Scope string `json:"scope"`
}

type ResetOut struct {
	Cleared int `json:"cleared"`
}

var ResetCache = rpc.JSON[ResetIn, ResetOut]("/reset_cache")

func registerAdminRPC(p *sdk.Plugin) {
	p.RPC(ResetCache).
		Permission(caller.ID("alonabot-plugin-ops").Or(caller.ID("alonabot-plugin-dashboard")).And(permission.Admin)).
		Handle(func(c *sdk.RPCContext, in ResetIn) (ResetOut, error) {
			slog.Info("cache reset requested", "caller", c.Caller(), "user", c.User(), "scope", in.Scope)
			return ResetOut{Cleared: 12}, nil
		})
}
```

### 在 RPC 中启动延续

一元 RPC 需立即返回凭据并在后台完成后续工作时，在 Handler 成功返回前调用 `c.Continue(...)`。延续回调继承原调用的可信用户与默认会话，因此可继续回复、调用工具或请求确认：

```go title="continue.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ReportRequest struct {
	Topic string `json:"topic"`
}

type ReportTicket struct {
	Accepted bool `json:"accepted"`
}

var GenerateReport = rpc.JSON[ReportRequest, ReportTicket]("/generate_report")

func registerAsyncReport(p *sdk.Plugin) {
	p.RPC(GenerateReport).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, in ReportRequest) (ReportTicket, error) {
			if err := c.Continue(func(next *sdk.ContinuationContext) error {
				return next.Reply("Report ready: " + in.Topic)
			}); err != nil {
				return ReportTicket{}, err
			}
			return ReportTicket{Accepted: true}, nil
		})
}
```

- 仅一元 RPC 支持 `c.Continue`（流式 RPC 或重复调用返回 `errcode.FailedPrecondition`）；原 Handler 返回错误时会丢弃已登记的延续。
- 延续回调没有入站事件，`next.Event()` 为 `nil`；若原 RPC 来自后台定时任务，则无默认会话和用户，无法 `Reply` 或请求确认。调用方与提供方应约定由哪一侧发送最终回复。

### 流式 RPC 与发现 {#streaming-rpc-and-discovery}

用 `rpc.StreamJSON[In, Delta, Out]` 声明增量服务，通过 `p.RPCStream` 注册。每次 `emit` 等待调用方确认后才推进序号；回调返回错误时停止发送：

```go title="stream.go"
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ExportRequest struct {
	Format string `json:"format"`
}

type ExportProgress struct {
	Stage string `json:"stage"`
}

type ExportResult struct {
	Lines int `json:"lines"`
}

var ExportStream = rpc.StreamJSON[ExportRequest, ExportProgress, ExportResult]("alonabot-plugin-reports/export")

func registerExportProvider(p *sdk.Plugin) {
	p.RPCStream(ExportStream).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, req ExportRequest, emit func(ExportProgress) error) (ExportResult, error) {
			if err := emit(ExportProgress{Stage: "collecting"}); err != nil {
				return ExportResult{}, err
			}
			if err := emit(ExportProgress{Stage: "formatting"}); err != nil {
				return ExportResult{}, err
			}
			return ExportResult{Lines: 42}, nil
		})
}

func callExport(c *sdk.CommandContext) error {
	result, err := ExportStream.Call(c, ExportRequest{Format: "csv"}, func(delta ExportProgress) error {
		slog.Debug("export progress", "stage", delta.Stage)
		return nil
	})
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("Exported %d lines.", result.Lines))
}
```

`rpc.Discover(c, rpc.Filter{...})` 按输入输出 Schema ID 与版本发现当前插件可访问的服务，结果按 `Priority`、`PluginID`、`RouteID` 排序，且不会唤醒处于休眠状态的提供方：

```go title="discover.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

func listVisibleRPCs(c *sdk.CommandContext) error {
	services, err := rpc.Discover(c, rpc.Filter{})
	if err != nil {
		return err
	}
	for _, svc := range services {
		slog.Debug("visible service", "target", svc.Target, "priority", svc.Priority)
	}
	return nil
}
```

## 广播 {#broadcasts}

用 `pubsub.New[T](name)` 声明 `pubsub.Topic[T]`，发布方和订阅方共用这份声明。

### 声明与发布

事件主题格式为 `发布方插件 ID/事件名`，插件只能发布以自己 ID 开头的主题：

```go title="alonabot-plugin-todo/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/pubsub"

type ItemDone struct {
	User string `json:"user"`
	Text string `json:"text"`
}

var Done = pubsub.New[ItemDone]("alonabot-plugin-todo/done")
```

```go title="alonabot-plugin-todo/publish.go"
package plugin

import (
	"example.com/alonabot-plugin-todo/api"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func finishTodo(c *sdk.CommandContext, text string) error {
	if _, err := api.Done.Publish(c, api.ItemDone{User: c.User(), Text: text}); err != nil {
		return err
	}
	return c.Reply("Marked done: " + text)
}
```

### 订阅

订阅回调按登记顺序执行，不携带触发消息的会话上下文；需要发消息时使用 `c.SendTo`：

```go title="subscribe.go"
package plugin

import (
	"log/slog"

	"example.com/alonabot-plugin-todo/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerSubscriber(p *sdk.Plugin, notifySession string) {
	p.Subscribe(api.Done).Handle(func(c *sdk.SubscriptionContext, e api.ItemDone) error {
		slog.Info("item done", "user", e.User)
		_, err := c.SendTo(notifySession, message.Text(e.User+" finished: "+e.Text))
		return err
	})
}
```

广播不保证送达：订阅方未运行或处理过慢时会丢弃事件且发布方无感知。需要确认结果时改用类型化 RPC，避免在订阅回调中执行耗时操作。

## 多插件测试

在 `plugintest` 中同时装载提供方与调用方即可端到端验证 RPC 和广播：

```go title="collab_test.go"
package plugin_test

import (
	"testing"

	todo "example.com/alonabot-plugin-todo"
	weather "example.com/alonabot-plugin-weather"

	"github.com/AlonaBot/AlonaBot/plugintest"
)

func TestWeatherRPC(t *testing.T) {
	h := plugintest.New(t).Plugin(weather.New()).Plugin(todo.New()).Start()
	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/weather Tokyo").RequireReply(t, "Sunny in Tokyo")
}
```
