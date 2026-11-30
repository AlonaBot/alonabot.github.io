---
title: 插件之间协作
description: 一个插件调用另一个插件的功能，或者广播通知。
---

每个插件是独立的程序，不能直接调用对方的函数。协作有两种方式：

| 方式 | 适合 | 特点 |
| --- | --- | --- |
| 服务 | 需要对方返回结果 | 一问一答，对方没在运行时调用失败 |
| 广播 | 只是通知「发生了某事」 | 发出去就不管了，没人收到也不报错 |

## 服务

以「天气插件提供查询，待办插件调用它」为例。

### 声明

服务的声明放在一个单独的包里，提供方和调用方都导入它：

```go title="alonabot-plugin-weather/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/service"

type QueryIn struct {
	City string `json:"city"`
}

type QueryOut struct {
	Summary string `json:"summary"`
}

var Query = service.JSON[QueryIn, QueryOut]("alonabot-plugin-weather/query")
```

服务的名字是「提供方的插件 ID/服务名」。

- 输入输出类型必须是包级的具名类型，不能是泛型；`alonabot build` 会检查并指出位置。
- 修改类型的字段后运行 `alonabot build`。不兼容的修改给类型加上 `SchemaVersion() uint32` 方法并提高版本号，没有这个方法时版本为 1。
- 已经有 Protobuf 定义时，用 `service.Proto` 声明，输入输出直接是 `proto.Message`。

### 提供

```go title="alonabot-plugin-weather/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/service"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	service.Serve(p, api.Query).Access(service.AccessPublic).
		Handle(func(c *sdk.ServiceContext, in api.QueryIn) (api.QueryOut, error) {
			return api.QueryOut{Summary: "Sunny in " + in.City}, nil
		})
	return p
}
```

### 调用

```go title="alonabot-plugin-todo/plugin.go"
import "example.com/alonabot-plugin-weather/api"

	p.Command("weather").Handle(func(c *sdk.CommandContext, city string) error {
		out, err := api.Query.Call(c, api.QueryIn{City: city})
		if err != nil {
			return err
		}
		return c.Reply(out.Summary)
	})
```

```text
> /weather Tokyo
Sunny in Tokyo
```

输入不符合声明时，提供方的 Handler 不会执行，调用方收到 `INVALID_ARGUMENT`（`invalid service input`）；返回值不符合声明时，调用方收到 `INTERNAL`（`invalid service output for "<服务名>"`）。

### 谁能调用

| `Access(...)` | 谁能调用 |
| --- | --- |
| `service.AccessPrivate` | 只有本插件（缺省） |
| `service.AccessAllowlist, "插件ID", ...` | 列出的插件 |
| `service.AccessPublic` | 所有插件 |

提供方的 Handler 里，`c.User()` 仍然是最初发消息的那个用户，所以可以照常用 `.Permission(...)` 限制。`c.Session()` 和 `c.ChatType()` 沿用原消息的会话和会话类型。没有真实入站事件时，`c.ChatType()` 返回 `message.ChatUnspecified`。`c.Caller()` 是调用方的插件 ID。

### 对方不在时

天气插件没安装或没启用时，`Call` 返回错误。待办插件应该能在没有它的情况下工作：

```go
	out, err := api.Query.Call(c, api.QueryIn{City: city})
	if errcode.Of(err) == errcode.Unavailable || errcode.Of(err) == errcode.NotFound {
		return c.Reply("Weather is not available.")
	}
```

## 广播

### 声明和发布

```go title="alonabot-plugin-todo/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/pubsub"

type ItemDone struct {
	User string `json:"user"`
	Text string `json:"text"`
}

var Done = pubsub.Define[ItemDone]("alonabot-plugin-todo/done")
```

```go title="alonabot-plugin-todo/plugin.go"
	_, err := api.Done.Publish(c, api.ItemDone{User: c.User(), Text: text})
```

插件只能发布以自己的 ID 开头的事件。

### 订阅

另一个插件里：

```go
import (
	"example.com/alonabot-plugin-todo/api"

	"github.com/AlonaBot/AlonaBot/sdk/pubsub"
)

	pubsub.Subscribe(p, api.Done).Handle(func(c *sdk.SubscriptionContext, e api.ItemDone) error {
		c.Logger().Info("item done", "user", e.User)
		return nil
	})
```

订阅的回调按顺序一个一个执行，里面不要做耗时的事，积压会占用插件的接收预算，连命令都会被拒绝。回调里没有用户和默认会话，发消息时用 `sdk.Send(ctx, 会话, 内容)` 或 `sdk.SendText(ctx, 会话, 文本)` 写明会话。

### 广播不保证送达

订阅方没在运行，或者一时处理不过来，这次广播就丢了，发布方不会知道。**不能丢的事情用服务。**

订阅的 Handler 不是由用户消息触发的，没有当前会话，`c.Reply` 用不了，要发消息用 `c.SendTo`。

## 让 AI 调用你的服务

给服务加上说明，[Agent](../usage/agent.md) 就可以在对话中调用它：

```go
import "github.com/AlonaBot/AlonaBot/sdk/tool"

	service.Serve(p, api.Query).Access(service.AccessPublic).
		Tool("Query the weather of a city", tool.DefaultAllow).Effect(tool.ReadOnly).
		Handle(query)
```

- 说明文字 — 告诉 AI 这个工具做什么，用英文写
- `tool.DefaultAllow` — AI 可以直接调用
- `tool.DefaultConfirm` — 调用前先问用户，用户点确认后才执行
- `.Effect(tool.ReadOnly)` — 只读数据。还有 `tool.Write`（会修改数据）和 `tool.Destructive`（会删除数据）

会修改或删除数据的工具应该用 `DefaultConfirm`。这些是缺省值，机器人主人可以在管理界面里调整。

### 在插件里调用工具

插件自己也可以按机器人主人设定的策略调用工具：

- `tool.List(c)` — 列出当前会话可用的工具，`Effect` 是声明的类别
- `tool.Invoke(c, "插件ID/服务名", args)` — 调用工具。策略为拒绝时返回 `PERMISSION_DENIED`；需要确认时框架先在当前会话发出带「允许」「拒绝」按钮的确认，拒绝返回 `PERMISSION_DENIED`，超时返回 `DEADLINE_EXCEEDED`
- `tool.Confirm(c, operation, summary, effect)` — 检查插件操作的策略。缺省为 `allow`，`confirm` 会展示 `summary` 并等待确认，`deny` 返回 `PERMISSION_DENIED`。返回 nil 后再执行操作

这三个函数都要在 Handler 或它的延续调用里使用。平台不支持按钮时，需要确认的调用返回 `UNSUPPORTED`。

机器人主人可在 WebUI 的工具策略中按操作设置 `confirm` 或 `deny`。插件操作的策略与注册 Agent 工具时的 `tool.DefaultConfirm` 分别生效。

例如，在清理已完成待办的 Handler 内先检查 `todo.clear`。`clearCompleted` 是插件自己的删除函数。要每次询问，先在 WebUI 将 `todo.clear` 设为 `confirm`。

```go
if err := tool.Confirm(c, "todo.clear", "Clear completed to-do items", tool.Destructive); err != nil {
    return err
}
return clearCompleted(c)
```

### 每次操作都请求确认

需要每次取得可信交互用户确认时，使用 `tool.ConfirmRequired(c, operation, summary, effect)`，即使策略为 `allow` 也展示确认。策略为 `deny` 时仍拒绝操作。确认成功后再执行副作用。

## 由管理员管理组件

使用 `sdk/packages` 在活跃 Handler 中管理组件。Core 根据触发原始消息的 Actor 检查管理员身份。

- `packages.List(c)` — 按 ID 排序的已安装组件，含版本、角色、来源及启用状态
- `packages.Install(c, "owner/repo")` — 从 GitHub Release 安装组件，返回组件信息、受影响对象和错误。出现错误时也保留已返回的结果

安装请求视为管理员已确认来源信任和同类组件替换。提供聊天命令时，在发起安装前向管理员展示仓库和预期替换的组件。

例如，在 `New` 中注册 `/components`，供 Core 管理员查看组件 ID 与版本。示例使用 `sdk/packages` 和 Go 标准库的 `strings`。

```go
p.Command("components").Permission(sdk.Admin).Handle(func(c *sdk.CommandContext) error {
    installed, err := packages.List(c)
    if err != nil {
        return err
    }
    if len(installed) == 0 {
        return c.Reply("No installed components.")
    }
    lines := make([]string, 0, len(installed))
    for _, component := range installed {
        lines = append(lines, component.ID+" "+component.Version)
    }
    return c.Reply(strings.Join(lines, "\n"))
})
```

## 测试

把两个插件都装进同一个测试：

```go
h := plugintest.Start(t,
	plugintest.Plugin(weather.New()),
	plugintest.Plugin(todo.New()),
)
```
