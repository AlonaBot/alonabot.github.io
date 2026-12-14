---
title: 回复消息
description: 回复文字和图片，读取用户、会话与消息信息。
---

Handler 的第一个参数 `c` 是调用上下文（`*sdk.CommandContext`），用于读取用户、会话和事件信息，以及回复消息。

## 回复

```go
// 只回文字
if err := c.Reply("Added: " + text); err != nil {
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

`message.Chain` 是一串内容，按顺序发出。`sent` 里有发出的消息的标识，之后可以用来[编辑或撤回](../advanced/media.md#编辑和撤回)。

一次调用里可以回复多次：

```go
func add(c *sdk.CommandContext, text string) error {
	if err := c.Reply("Saving..."); err != nil {
		return err
	}
	return c.Reply("Added: " + text)
}
```

`Reply`、返回值自动回复和 `Stream` 使用配置文件的[回复方式](../usage/settings.md#回复方式)。提及、引用和前缀只装饰本次调用的第一条配置回复。`Send` 和 `SendTo` 缺省直接发送。`send.Options{ReplyConfig: true}` 适用于当前调用的默认会话，例如 `c.Send(content, send.Options{ReplyConfig: true})`。发往其他会话时，直接调用 `c.SendTo(sid, content)`。部分发送成功时，调用同时返回回执和错误。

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
| `c.Session()` | 所在的会话，如 `main:group:-100123` |
| `c.Text()` | 消息里的文字 |
| `c.IsPrivate()`、`c.IsGroup()` | 是私聊还是群聊 |
| `c.Event()` | 完整的事件，包括消息 ID、时间、原始内容 |

`c.User()` 返回 `平台:用户ID`，`c.Session()` 返回 `实例:类型:会话ID[#话题]`。把它们存进数据库，之后可以区分用户或向保存的会话发送消息。

给待办清单加上「谁的待办」：

```go
	todo.Command("add").Description("Add a to-do item").RawTail().
		Handle(func(c *sdk.CommandContext, text string) error {
			return c.Reply(fmt.Sprintf("Added for %s: %s", c.User(), text))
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
| 文本匹配、Raw、新消息订阅 | `MessageContext` |
| 正则匹配 | `RegexContext` |
| 会话事件 | `EventContext` |
| 账号事件 | `AccountContext` |
| 按钮 | `ButtonContext` |
| 规则 | `RuleContext` |
| 普通与流式 RPC | `RPCContext` |
| AI Hook | `AgentHookContext` |
| 静态与动态任务 | `TaskContext` |
| PubSub 订阅 | `SubscriptionContext` |
| 入站 Hook | `PreEventContext`、`AccountPreEventContext` |
| 出站 Hook | `BeforeSendContext`、`AfterSendContext` |
| 延续 | `ContinuationContext` |

RPC 与 AI Hook 只读取调用方、用户、会话和平台 ID（`AdapterID()`），不收发消息，结果返回给调用方处理。任务和订阅用 `SendTo` 等显式目标操作发送消息；等待消息放在延续中调用 `Wait`。回调返回后，Context 及其绑定的客户端共同失效。

## 出错时

Handler 返回的 `error` 会记到日志里，不会发给用户。要告诉用户出了什么问题，自己回复一句：

```go
func done(c *sdk.CommandContext, number int) error {
	if number < 1 {
		return c.Reply("The number starts from 1.")
	}
	// ...
	return c.Reply("Done.")
}
```

需要让调用方（比如调用你服务的插件）区分错误类型时，用 `sdk/errcode` 返回带错误码的错误，例如 `errcode.InvalidArgument.New("invalid input")` 或 `errcode.InvalidArgument.Errorf("invalid field %s", name)`；用 `errcode.Of(err)` 读取错误链里的错误码，全部错误码见[错误码](../reference/errors.md)。

## 日志

用标准库的 `log/slog`。处理函数里写的日志会自动归到这次调用，在管理界面里能和这次命令的其他步骤一起查看：

```go
slog.Info("item added", "user", c.User())
```

自己用 `go` 启动的协程不会自动归到这次调用。在启动前取出 `c.Logger()`，在协程里用它写日志：

```go
logger := c.Logger()
go func() {
	logger.Info("report generated")
}()
```

`iter.Pull` 的迭代函数也在另一个协程里运行，同样用 `c.Logger()`。

日志用英文写。不要用 `fmt.Println`：插件的标准输出有别的用途，往里写内容会让插件出错。终端对话时屏幕上只显示警告和错误，完整日志在 `data/logs/` 里。

下一页：[配置](config.md)。
