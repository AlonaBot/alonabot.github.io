---
title: 插件之间协作
description: 一个插件调用另一个插件的功能，或者广播通知。
---

Core 可以在独立进程中启动插件，也可以在同一个 Go 进程中加载插件。插件通过以下接口协作：

| 方式 | 适合 | 特点 |
| --- | --- | --- |
| 类型化 RPC | 需要对方返回结果 | 一问一答，对方没在运行时调用失败 |
| 广播 | 只是通知「发生了某事」 | 发出去就不管了，没人收到也不报错 |

## 查询消息历史 {#message-history}

`sdk/history` 读取[按 Profile 开启的共享归档](profiles.md#message-archive)。插件私有的对话记录使用 `sdk/conversation`。在消息处理函数中，按时间和记录键升序查询当前会话：

```go
q := history.QueryRequest{Session: c.Session(), Limit: 20}
page, err := history.Query(c, q)
if err != nil {
    return err
}
return c.Reply(fmt.Sprintf("本页共 %d 条记录", len(page.Records)))
```

- `Query` 可按 `SenderID`、`Keyword`、`SegmentType` 和时间范围 `[Since, Until)` 筛选。`page.Next` 非空时设置 `q.After = page.Next`，保持筛选条件再查。归档关闭时返回 `errcode.FailedPrecondition`。
- `history.Get(c, c.Session(), "42")` 按平台消息 ID 查单条记录。撤回记录的 `Deleted` 为真且消息链为空；找不到记录时返回 `errcode.NotFound`。
- `history.SupportsPull(c, c.Session())` 检查实例和会话类型。支持时用 `history.Pull(c, history.PullRequest{Session: c.Session()})` 向[平台补拉一页](../develop/adapter.md#history-reader)，下一页把 `NextToken` 传给 `Token`。归档关闭时也可补拉，开启时结果会写入归档。平台不支持时返回 `errcode.Unsupported`；出错时也要检查返回的部分页面。
- `history.ClearCurrent(c)` 立即清除当前会话的归档正文。Core 校验当前聊天调用的发起人，非机器人管理员收到 `errcode.PermissionDenied`。工具调用仅可读取当前会话，无权清除。

本地查询 `Query` 自动排除已撤回的记录。`page.Next == nil` 表示已读完本地匹配的记录。`page.Coverage.Gap` 汇总启动或上次清除以来的归档写入失败次数及首次、最近失败时间。

平台补拉 `Pull` 使用 `page.NextToken` 续拉。查看 `page.Coverage.Complete` 判断平台是否确认覆盖完整。

## 类型化 RPC

以「天气插件提供查询，待办插件调用它」为例。

### 声明

服务的声明放在一个单独的包里，提供方和调用方都导入它：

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

服务的名字是「提供方的插件 ID/服务名」。

- 输入输出类型必须是包级的具名类型，不能是泛型；`alonabot build` 会检查并指出位置。
- 修改类型的字段后运行 `alonabot build`。不兼容的修改给类型加上 `SchemaVersion() uint32` 方法并提高版本号，没有这个方法时版本为 1。
- 已经有 Protobuf 定义时，用 `rpc.Proto` 声明，输入输出直接是 `proto.Message`。

### 提供

```go title="alonabot-plugin-weather/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-weather"})
	p.RPC(api.Query).Access(rpc.AccessPublic).
		Handle(func(c *sdk.RPCContext, in api.QueryIn) (api.QueryOut, error) {
			return api.QueryOut{Summary: "Sunny in " + in.City}, nil
		})
	return p
}
```

### 调用

```go title="alonabot-plugin-todo/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	type WeatherArgs struct {
		City string `arg:"city"`
	}
	p.Command("weather").Handle(func(c *sdk.CommandContext, args WeatherArgs) error {
		out, err := api.Query.Call(c, api.QueryIn{City: args.City})
		if err != nil {
			return err
		}
		return c.Reply(out.Summary)
	})
	return p
}
```

```text
> /weather Tokyo
Sunny in Tokyo
```

输入不符合声明时，提供方的 Handler 不会执行，调用方收到 `INVALID_ARGUMENT`（`invalid service input`）；返回值不符合声明时，调用方收到 `INTERNAL`（`invalid service output for "<服务名>"`）。

### 谁能调用

以下规则适用于插件调用。

| `Access(...)` | 谁能调用 |
| --- | --- |
| `rpc.AccessPrivate` | 只有本插件（缺省） |
| `rpc.AccessAllowlist, "插件ID", ...` | 本插件和列出的插件 |
| `rpc.AccessPublic` | 已激活的插件 |

提供方的 Handler 里，`c.User()` 仍然是最初发消息的那个用户，所以可以照常用 `.Permission(...)` 限制。`c.Session()` 和 `c.ChatType()` 沿用原消息的会话和会话类型。没有真实入站事件时，`c.ChatType()` 返回 `message.ChatUnspecified`。`c.Caller()` 是调用方的插件 ID。

### 对方不在时

天气插件没安装或没启用时，`Call` 返回错误。待办插件应该能在没有它的情况下工作：

```go
	out, err := api.Query.Call(c, api.QueryIn{City: args.City})
	if errcode.Of(err) == errcode.Unavailable || errcode.Of(err) == errcode.NotFound {
		return c.Reply("Weather is not available.")
	}
	if err != nil {
		return err
	}
	return c.Reply(out.Summary)
```

### 流式 RPC 与发现

用 `rpc.StreamJSON[In, Delta, Out]` 声明增量输出，通过 `p.RPCStream(stream)` 登记。Handler 接收 `*sdk.RPCContext`、输入及 `func(Delta) error` 回调。回调报错时返回该错误，停止发送增量。调用方给 `Call` 传入增量回调，流结束后取得最终结果和错误。用 `rpc.Discover(c, rpc.Filter{...})` 按 Schema ID 和版本发现当前调用方可访问的 RPC，查询时不会唤醒提供方。

## 广播

### 声明和发布

```go title="alonabot-plugin-todo/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/pubsub"

type ItemDone struct {
	User string `json:"user"`
	Text string `json:"text"`
}

var Done = pubsub.Topic[ItemDone]("alonabot-plugin-todo/done")
```

```go title="alonabot-plugin-todo/plugin.go"
	_, err := api.Done.Publish(c, api.ItemDone{User: c.User(), Text: text})
```

插件只能发布以自己的 ID 开头的事件。

### 订阅

另一个插件里，在 `New()` 中调用 `register(p)`：

```go
import (
	"log/slog"

	"example.com/alonabot-plugin-todo/api"
	"github.com/AlonaBot/AlonaBot/sdk"
)

func register(p *sdk.Plugin) {
	p.Subscribe(api.Done).Handle(func(c *sdk.SubscriptionContext, e api.ItemDone) error {
		slog.Info("item done", "user", e.User)
		return nil
	})
}
```

订阅回调按登记顺序执行。把耗时操作移出回调，避免积压占用插件的接收预算。

### 广播不保证送达

订阅方没在运行，或者一时处理不过来，这次广播就丢了，发布方不会知道。**需要取得处理结果时用 RPC。**

订阅的 Handler 不是由用户消息触发的，没有当前会话，`c.Reply` 用不了，要发消息用 `c.SendTo`。

## 注册 AI 工具

在天气插件的 `New` 函数里注册工具，[Agent](../usage/agent.md) 就能在对话中查询天气。其他插件需要通过类型化 RPC 查询时，另用 `p.RPC(method)` 登记。两个 Handler 可以复用同一个查询函数。

```go
import "github.com/AlonaBot/AlonaBot/sdk/tool"

p.Tool("query").Description("Query the weather of a city").
	DefaultPolicy(tool.DefaultAllow).Effect(tool.ReadOnly).Access(tool.AccessPublic).
	Handle(func(_ *sdk.ToolContext, in api.QueryIn) (api.QueryOut, error) {
		return api.QueryOut{Summary: "Sunny in " + in.City}, nil
	})
```

工具的完整名称为 `alonabot-plugin-weather/query`（`plugin_id/name`）。`DefaultAllow` 允许直接调用。写入（`tool.Write`）或删除（`tool.Destructive`）数据的工具应使用 `DefaultConfirm`。机器人主人可以在 WebUI 中调整默认策略。用 `.Access(tool.AccessAllowlist, "插件ID")` 限制调用方，`.Permission(...)` 检查用户权限，`.Reentrant()` 允许受控重入。每条工具登记以一次 `Handle` 结束，遗漏或重复时启动会报告工具名。

### AI 工具可见性

Agent 开启工具搜索后，插件工具默认延后可见。模型起初只看到 `ToolSearch`，需要时再通过它查找工具、加载完整定义并调用。

- `.Visible()` 让工具常驻可见，模型一开始就能看到完整定义。
- `.Visible(check)` 在每次 `tool.List` 时按当前调用者和会话判断。只有返回 `true` 才常驻；返回 `false`、判断出错或超时、提供方休眠时，工具仍可通过 `ToolSearch` 找到并调用。

管理员仍可通过工具策略禁用工具。判断应只读，避免在判断中调用 `tool.List`。

例如，让天气查询工具在私聊中或调用者是机器人管理员时常驻。下面的注册函数使用 `sdk`、`sdk/visible` 和 `sdk/permission`：

```go
func registerWeather(p *sdk.Plugin) {
    p.Tool("weather").Description("Query the weather of a city").
        Visible(visible.Any(visible.Private(), visible.Has(permission.Admin))).
        Handle(func(_ *sdk.ToolContext, in struct{ City string `json:"city"` }) (string, error) {
            return "Sunny in " + in.City, nil
        })
}
```

`sdk/visible` 提供 `Private()`（私聊）、`Group()`（群聊）、`Has(p)`（满足权限）和 `FromAdapterIDs(ids...)`（匹配任一 Adapter ID）。用 `Any(...)` 要求至少一项满足，用 `All(...)` 要求全部满足。

条件依赖插件自身状态时，手写 `sdk.VisibilityCheck`。例如，只在当前 Adapter 配有默认城市时让城市查询工具常驻：

```go
func registerCity(p *sdk.Plugin) {
    cities := map[string]string{"telegram": "Tokyo"}
    p.Tool("default_city").Description("Look up the default city for this adapter").
        Visible(func(c *sdk.VisibilityContext) (bool, error) {
            return cities[c.AdapterID()] != "", nil
        }).
        Handle(func(c *sdk.ToolContext, _ struct{}) (string, error) {
            if city := cities[c.AdapterID()]; city != "" {
                return city, nil
            }
            return "No default city configured.", nil
        })
}
```

### 在插件里调用工具

插件自己也可以按机器人主人设定的策略调用工具：

- `tool.List(c)` — 列出当前会话可用的工具，`Effect` 是声明的类别
- `tool.Invoke(c, "插件ID/工具名", args)` — 调用工具。策略为拒绝时返回 `PERMISSION_DENIED`；需要确认时框架先在当前会话发出带「允许」「拒绝」按钮的确认，拒绝返回 `PERMISSION_DENIED`，超时返回 `DEADLINE_EXCEEDED`
- `tool.Authorize(c, operation, summary, effect)` — 检查插件操作的策略。缺省为 `allow`，`confirm` 会展示 `summary` 并等待确认，`deny` 返回 `PERMISSION_DENIED`。返回 nil 后再执行操作

这三个函数都要在 Handler 或它的延续调用里使用。平台不支持按钮时，需要确认的调用返回 `UNSUPPORTED`。

机器人主人可在 WebUI 的工具策略中按操作设置 `confirm` 或 `deny`。插件操作的策略与注册 Agent 工具时的 `tool.DefaultConfirm` 分别生效。

例如，在清理已完成待办的 Handler 内先检查 `todo.clear`。`clearCompleted` 是插件自己的删除函数。要每次询问，先在 WebUI 将 `todo.clear` 设为 `confirm`。

```go
if err := tool.Authorize(c, "todo.clear", "Clear completed to-do items", tool.Destructive); err != nil {
    return err
}
return clearCompleted(c)
```

### 每次操作都请求确认

需要每次取得可信交互用户确认时，使用 `tool.RequireConfirmation(c, operation, summary, effect)`，即使策略为 `allow` 也展示确认。策略为 `deny` 时仍拒绝操作。确认成功后再执行副作用。

## 由管理员管理组件

使用 `sdk/packages` 在活跃 Handler 中管理组件。Core 根据触发原始消息的 Actor 检查管理员身份。

- `packages.List(c)` — 按 ID 排序的已安装组件，含版本、角色、来源及启用状态
- `packages.Install(c, "owner/repo")` — 从 GitHub Release 安装组件，返回组件信息、受影响对象和错误。出现错误时也保留已返回的结果

安装请求视为管理员已确认来源信任和同类组件替换。提供聊天命令时，在发起安装前向管理员展示仓库和预期替换的组件。

例如，在 `New` 中注册 `/components`，供 Core 管理员查看组件 ID 与版本。示例使用 `sdk/packages` 和 Go 标准库的 `strings`。

```go
p.Command("components").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
    installed, err := packages.List(c)
    if err != nil {
        return err
    }
    if len(installed) == 0 {
        return c.Reply("No installed components.")
    }
    lines := make([]string, 0, len(installed))
    for _, item := range installed {
        lines = append(lines, item.ID+" "+item.Version)
    }
    return c.Reply(strings.Join(lines, "\n"))
})
```

## 测试

把两个插件都装进同一个测试：

```go
h := plugintest.New(t).Plugin(weather.New()).Plugin(todo.New()).Start()
alice := plugintest.User{ID: "alice"}
h.Text(plugintest.Private(alice.ID), alice, "/weather Tokyo").RequireReply(t, "Sunny in Tokyo")
```
