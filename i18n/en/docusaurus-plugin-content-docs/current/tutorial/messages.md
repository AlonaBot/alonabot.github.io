---
title: Replying to messages
description: Reply with text and images, and read user, session, and message information.
---

The first Handler parameter, `c`, is the call context (`*sdk.CommandContext`). Use it to read user, session, and event information and reply to messages.

## Reply

```go
// Reply with text
if err := c.Reply("Added: " + text); err != nil {
    return err
}

// Follow up with an image
return c.Reply("Here you go", message.ImageURL("https://example.com/cat.png"))
```

`message` is the `github.com/AlonaBot/AlonaBot/sdk/message` package. Common content types:

| Expression | Content |
| --- | --- |
| `message.Text("...")` | Text |
| `message.ImageURL(url)` | Image |
| `message.VideoURL(url)`, `message.VoiceURL(url)` | Video or voice |
| `message.FileURL(url, filename)` | File |
| `message.Mention(userID)` | User mention |
| `message.Quote(ref)` | Quoted message |

Use `c.Send` to arrange the content yourself or access the send result:

```go
sent, err := c.Send(message.Chain{
	message.ImageURL("https://example.com/cat.png"),
	message.Text("A cat"),
})
```

`message.Chain` sends content in order. `sent` contains the sent message identifiers, which you can later use to [edit or delete](../advanced/media.md#edit-and-delete) the message.

A Handler can reply multiple times:

```go
func add(c *sdk.CommandContext, text string) error {
	if err := c.Reply("Saving..."); err != nil {
		return err
	}
	return c.Reply("Added: " + text)
}
```

`Reply`, automatic replies from return values, and `Stream` use the profile's [reply behavior](../usage/settings.md#reply-behavior). Mentions, quotes, and prefixes decorate only the first configured reply in a call. `Send` and `SendTo` send directly by default. Use `send.Options{ReplyConfig: true}` for the current call's default session, for example `c.Send(content, send.Options{ReplyConfig: true})`. To send to another session, call `c.SendTo(sid, content)` directly. A partial send returns both a receipt and an error.

## Reply through a return value

When a Handler returns `(message.Content, error)`, the framework sends the returned content automatically:

```go
	p.Command("ping").Handle(func(c *sdk.CommandContext) (message.Content, error) {
		return message.Text("pong"), nil
	})
```

Returning `nil` skips the reply.

## Call context

| Expression | Result |
| --- | --- |
| `c.User()` | Sender, such as `telegram:123456` |
| `c.Session()` | Session, such as `main:group:-100123` |
| `c.Text()` | Message text |
| `c.IsPrivate()`, `c.IsGroup()` | Whether this is a private or group chat |
| `c.Event()` | Full event, including message ID, timestamp, and raw content |

`c.User()` returns `platform:userID`. `c.Session()` returns `instance:type:chatID[#thread]`. Store them to identify users or send messages to the session later.

Track who owns each todo:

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

The terminal chat user is always `console:local`.

## Context by callback

Callback contexts implement `context.Context` and can be passed to SDK clients:

| Callback | Context |
| --- | --- |
| Path commands | `CommandContext` |
| Text matchers, Raw, and new-message subscriptions | `MessageContext` |
| Regular expressions | `RegexContext` |
| Session events | `EventContext` |
| Account events | `AccountContext` |
| Buttons | `ButtonContext` |
| Rules | `RuleContext` |
| Unary and streaming RPC | `RPCContext` |
| AI Hook | `AgentHookContext` |
| Static and dynamic tasks | `TaskContext` |
| PubSub subscriptions | `SubscriptionContext` |
| Incoming Hook | `PreEventContext`, `AccountPreEventContext` |
| Outgoing Hooks | `BeforeSendContext`, `AfterSendContext` |
| Continuations | `ContinuationContext` |

RPC handlers and AI Hooks only read the caller, user, chat and platform ID (`AdapterID()`). They do not send messages; return the result to the caller instead. Tasks and subscriptions send with explicit targets such as `SendTo`. Use `Wait` inside a continuation. The Context and its bound clients expire when the callback returns.

## Errors

An `error` returned by a Handler is logged. To explain the problem to the user, send a reply:

```go
func done(c *sdk.CommandContext, number int) error {
	if number < 1 {
		return c.Reply("The number starts from 1.")
	}
	// ...
	return c.Reply("Done.")
}
```

When callers (such as plugins calling your service) need to tell errors apart, return coded errors from `sdk/errcode`, such as `errcode.InvalidArgument.New("invalid input")` or `errcode.InvalidArgument.Errorf("invalid field %s", name)`; `errcode.Of(err)` reads the code from an error chain. See [Error codes](../reference/errors.md) for the full list.

## Logging

Use the standard `log/slog` package. Logs written in a handler are attached to the current call automatically, so the admin interface shows them with the other steps of the same command:

```go
slog.Info("item added", "user", c.User())
```

Goroutines you start with `go` are not attached automatically. Get `c.Logger()` before starting one and use it inside:

```go
logger := c.Logger()
go func() {
	logger.Info("report generated")
}()
```

The iterator function passed to `iter.Pull` also runs in another goroutine, so use `c.Logger()` there too.

Write logs in English. Avoid `fmt.Println`: plugin standard output carries protocol data, so writing to it breaks communication. Terminal chat shows warnings and errors; full logs are stored in `data/logs/`.

Next: [Configuration](config.md).
