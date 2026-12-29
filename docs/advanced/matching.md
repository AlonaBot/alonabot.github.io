---
title: 文本匹配与事件
description: 不用命令前缀按消息内容触发，以及订阅会话、账号和平台扩展事件。
---

文本匹配按消息内容触发 Handler；事件订阅处理新消息、成员变动、消息撤回、账号上下线及平台扩展事件。

## 按内容匹配

```go
package plugin

import "github.com/AlonaBot/AlonaBot/sdk"

func registerMatchers(p *sdk.Plugin) {
	p.FullMatch("hello", "hi").IgnoreCase().
		Handle(func(c *sdk.MessageContext) error {
			return c.Reply("Hello!")
		})

	p.Regex(`^remind me in (\d+) minutes$`).
		Handle(func(c *sdk.RegexContext) error {
			return c.Reply("OK, in " + c.Match()[1] + " minutes.")
		})
}
```

| 方法 | 触发条件 |
| --- | --- |
| `p.FullMatch("a", "b")` | 消息全文等于其中之一 |
| `p.Keyword("a", "b")` | 消息包含其中之一 |
| `p.StartsWith("a", "b")` | 消息以其中之一开头 |
| `p.EndsWith("a", "b")` | 消息以其中之一结尾 |
| `p.Regex(expr)` | 符合 Go 标准库 `regexp` 表达式（`c.Match()[0]` 为整段，`[1:]` 为捕获组） |

加 `.IgnoreCase()` 忽略大小写；用 `c.Text()` 读取消息文本。

## 处理所有消息

`p.OnMessage()` 和 `s.OnMessage()` 订阅新消息。在事件路由上用 `.Permission(...)` 和 `.Priority(...)` 设置权限和顺序。`rule.NotCommand()` 跳过已消费的命令，`ChatTypes` 按会话类型过滤，`ToMe` 只接收私聊、提及或回复机器人的消息。

监听器只接收传播到该阶段的消息。`OnMessage` 只订阅事件，不触发 `command.invoked`，也不计入 WebUI 的命令次数。需要在命令与 Agent 之前处理内容时，使用 [BeforeEvent](hooks.md#before-processing-beforeevent)。

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/rule"
)

func registerMessageHandlers(p *sdk.Plugin) {
	p.OnMessage().ID("echo").Permission(permission.User).Priority(10).
		Filter(event.MessageFilter{ChatTypes: []message.ChatType{message.ChatGroup}}).
		Rule(rule.NotCommand()).
		Handle(func(c *sdk.MessageContext) error {
			return c.Reply("You said: " + c.Text())
		})

	p.OnMessage().ID("chat").Filter(event.MessageFilter{ToMe: true}).
		Rule(rule.NotCommand()).
		Handle(func(c *sdk.MessageContext) error {
			return c.Reply("I heard you: " + c.Text())
		})
}
```

相同事件的多个 Handler 默认共用路由 ID，重复注册会在启动时报错，须用 `.ID(...)` 区分。

## 会话事件与账号事件

| 事件 | 触发时机 | 载荷类型 | 登记入口 |
| --- | --- | --- | --- |
| `event.MessageCreated` | 新消息 | `*message.CreatedPayload` | `p.On` |
| `event.MessageEdited` | 消息被编辑 | `*message.EditedPayload` | `p.On` |
| `event.MessageDeleted` | 消息被撤回 | `*message.DeletedPayload` | `p.On` |
| `event.MemberJoined`、`event.MemberLeft` | 成员进群、退群 | `*message.MemberPayload` | `p.On` |
| `event.ReactionAdded` | 消息新增表情回应 | `*message.ReactionAddedPayload` | `p.On` |
| `event.BotOnline`、`event.BotOffline` | 机器人账号上线、下线 | `*message.BotOnlinePayload`、`*message.BotOfflinePayload` | `p.OnAccount` |
| `event.CommandMenuReady` | 手动菜单可接管 | `*message.CommandMenuReadyPayload` | `p.OnAccount` |

会话事件接收 `*sdk.EventContext`，账号事件接收 `*sdk.AccountContext`（无默认会话，发消息时用 `c.SendTo`）：

```go
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerEvents(p *sdk.Plugin) {
	p.On(event.MemberJoined).
		Handle(func(c *sdk.EventContext, e *message.MemberPayload) error {
			return c.Reply("Welcome!", message.Mention(e.MemberExternalUserID))
		})

	p.OnAccount(event.BotOnline).
		Handle(func(c *sdk.AccountContext, e *message.BotOnlinePayload) error {
			slog.Info("bot account online",
				"adapter", e.AdapterID,
				"instance", e.AdapterInstanceID,
				"account", e.AccountID,
				"name", e.AccountDisplayName,
			)
			if sid := c.Config().String("notify_session"); sid != "" {
				_, err := c.SendTo(sid, message.Text("Account online: "+e.AdapterInstanceID))
				return err
			}
			return nil
		})
}
```

平台不产生的事件永远不会触发对应 Handler。

## 平台特有的事件

平台可以声明标准事件之外的扩展事件。订阅时使用对应 Adapter 导出的事件变量，或按约定声明 `event.Chat[T](name, version)`：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/event"
)

type Poke struct {
	TargetID string `json:"target_id"`
}

var poke = event.Chat[Poke]("example.poke", 1)

func registerPoke(p *sdk.Plugin) {
	p.On(poke).Handle(func(c *sdk.EventContext, e *Poke) error {
		return c.Reply("Don't poke me!")
	})
}
```

官方平台的扩展事件见 [Telegram SDK](../platforms/telegram-sdk.md) 与 [OneBot 11 SDK](../platforms/onebot11-sdk.md)。
