---
title: 回复消息
description: 回复文字和图片，读取用户、会话与消息信息。
---

Handler 的第一个参数 `c` 是调用上下文（`*sdk.CommandContext`），用于读取用户、会话和事件信息，以及回复消息。

## 回复

在[添加待办的处理函数](commands.md)里，`args.Text` 保存待办的完整文本。

```go
// 只回文字
if err := c.Reply("Added: " + args.Text); err != nil {
    return err
}

// 再发一条带图回复
return c.Reply("Here you go", message.ImageURL("https://example.com/cat.png"))
```

`message` 是 `github.com/AlonaBot/AlonaBot/sdk/message` 包。常用的内容：

| 写法 | 内容 |
| --- | --- |
| `message.Text("...")` | 文字 |
| `message.ImageURL(url)` | 图片 |
| `message.VideoURL(url)`、`message.VoiceURL(url)` | 视频、语音 |
| `message.FileURL(url, filename)` | 文件 |
| `message.Mention(userID)` | @某人 |
| `message.Quote(ref)` | 引用一条消息 |

需要完全自己排列内容，或者要拿到发送结果时，用 `c.Send`：

```go
sent, err := c.Send(message.Chain{
	message.ImageURL("https://example.com/cat.png"),
	message.Text("A cat"),
})
```

`message.Chain` 是一串内容，按顺序发出。`sent` 里有发出的消息的标识，之后可以用来[编辑或撤回](../advanced/messaging.md#编辑和撤回)。

一次调用里可以回复多次：

```go
func add(c *sdk.CommandContext, args AddArgs) error {
	if err := c.Reply("Saving..."); err != nil {
		return err
	}
	return c.Reply("Added: " + args.Text)
}
```

`Reply` 和返回值自动回复遵循[回复方式](../usage/settings.md#回复方式)。只有命令的第一条配置回复会自动添加提及、引用和前缀。事件回复、Agent 普通对话和 `Stream` 保留长消息合并转发规则。

`Send` 和 `SendTo` 默认直接发送。对当前会话使用 `c.Send` 时，`send.Options{ForwardConfig: true}` 只启用平台合并转发阈值，`ReplyConfig: true` 同时启用命令回复规则。可用 `send.Options{Mention: true, Quote: true}` 显式提及和引用。多段发送部分成功时，请同时检查回执和错误。

```go
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func sendCatCard(c *sdk.CommandContext) error {
	content := message.Chain{
		message.ImageURL("https://example.com/cat.png"),
		message.Text("A cat"),
	}
	receipt, err := c.Send(content, send.Options{ReplyConfig: true})
	if err != nil {
		if receipt != nil && receipt.Status == message.SendPartial {
			slog.Warn("partial delivery", "refs", receipt.Refs(), "error", err)
		}
		return err
	}
	return nil
}
```

发往其他会话或需要精确映射片段下标时，见[消息进阶](../advanced/messaging.md)。

## 用返回值回复

Handler 返回 `(message.Content, error)` 时，框架自动发送返回的内容：

```go
	p.Command("ping").Handle(func(c *sdk.CommandContext) (message.Content, error) {
		return message.Text("pong"), nil
	})
```

返回 `nil` 表示这次不回复。

## 调用上下文

| 写法 | 得到 |
| --- | --- |
| `c.User()` | 发消息的用户，如 `telegram:123456` |
| `c.Session()` | 所在的聊天会话 SID，如 `main:group:-100123` |
| `c.Text()` | 消息里的文字 |
| `c.IsPrivate()`、`c.IsGroup()` | 是私聊还是群聊 |
| `c.Event()` | 完整的事件，包括消息 ID、时间、原始内容 |

`c.User()` 返回 `平台:用户ID`；`c.Session()` 返回聊天会话 SID，格式为 `实例:类型:会话ID[#话题]`（例如 `main:group:-100123#45`），用来标识聊天位置，区别于组件进程与 Core 之间的协议连接 **Wire Session**。把 `c.User()` 与 `c.Session()` 存进数据库，之后可以区分用户或向保存的会话发送消息。

给待办清单加上「谁的待办」：

```go
	todo.Command("add").Description("Add a to-do item").
		Handle(func(c *sdk.CommandContext, args AddArgs) error {
			return c.Reply(fmt.Sprintf("Added for %s: %s", c.User(), args.Text))
		})
```

```text
> /todo add buy milk
Added for console:local: buy milk
```

终端对话里的用户固定是 `console:local`。

## 按回调选择 Context

各类回调的 Context 均实现 `context.Context`，可传给 SDK 客户端：

| 回调 | Context |
| --- | --- |
| 路径命令 | `CommandContext` |
| 文本匹配、新消息订阅 | `MessageContext` |
| 正则匹配 | `RegexContext` |
| 会话事件 | `EventContext` |
| 账号事件 | `AccountContext` |
| 按钮 | `ButtonContext` |
| 规则 | `RuleContext` |
| 普通与流式 RPC | `RPCContext`（普通 RPC 支持 `Continue`） |
| AI Hook | `AgentHookContext` |
| 静态与动态任务 | `TaskContext` |
| PubSub 订阅 | `SubscriptionContext` |
| 入站 Hook | `BeforeEventContext`、`AccountBeforeEventContext` |
| 出站 Hook | `BeforeSendContext`、`AfterSendContext` |
| 延续 | `ContinuationContext`（可由消息、按钮或普通 RPC 的 `Continue` 启动） |

RPC 与 AI Hook 只读取调用方、用户、聊天会话 SID 和平台 ID（`AdapterID()`），不在处理函数内直接收发消息，结果返回给调用方处理。普通 RPC 处理函数可在返回前调用一次 `RPCContext.Continue`，在返回成功后启动一个独立的 `ContinuationContext` 后台延续（保留当前调用的可信身份，流式 RPC 不支持，返回错误时丢弃延续）；由 `RPCContext.Continue` 启动的延续没有入站事件，`Event()` 返回 `nil`，若原始调用没有继承会话或用户（例如来自定时任务），则无法调用 `Reply` 或 `Wait`。任务和订阅用 `SendTo` 等显式目标操作发送消息；等待用户下一条消息放在延续中调用 `Wait`（见[多轮对话](conversation.md#在-handler-中途转入延续调用)）。回调返回后，Context 及其绑定的客户端共同失效。

## 出错时

Handler 返回的 `error` 会记到日志里，不会发给用户。要告诉用户出了什么问题，自己回复一句：

```go
func done(c *sdk.CommandContext, number int) error {
	if number < 1 {
		return c.Reply("The number starts from 1.")
	}
	slog.Info("item completed", "user", c.User(), "number", number)
	return c.Reply(fmt.Sprintf("Item %d done.", number))
}
```

需要让调用方（比如调用你服务的插件）区分错误类型时，用 `sdk/errcode` 构造与识别错误码，全部错误码见[错误码](../reference/errors.md)：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func validateTitle(title string) error {
	if title == "" {
		return errcode.InvalidArgument.New("title is required")
	}
	return nil
}

func editOrReply(c *sdk.CommandContext, ref, text string) error {
	if _, err := c.Edit(ref, message.Text(text)); err != nil {
		if errcode.Of(err) == errcode.Unsupported {
			return c.Reply(text)
		}
		return err
	}
	return nil
}
```

## 日志

用标准库的 `log/slog`。处理函数里写的日志会自动归到这次调用，在管理界面里能和这次命令的其他步骤一起查看：

```go
slog.Info("item added", "user", c.User())
```

回调中启动的协程（包括 `iter.Pull` 的迭代协程）会自动关联当前调用，直接用 `slog` 记录日志。回调返回或取消后，派生协程的日志只保留组件来源。

日志用英文写。不要用 `fmt.Println`：插件的标准输出有别的用途，往里写内容会让插件出错。终端对话时屏幕上只显示警告和错误，完整日志在 `data/logs/` 里。

下一页：[配置](config.md)。
