---
title: Replying to messages
description: Reply with text and images, and read user, session, and message information.
---

The first Handler parameter, `c`, is the call context (`*sdk.CommandContext`). Use it to read user, session, and event information and reply to messages.

## Reply

In the [add handler](commands.md), `args.Text` holds the full to-do text.

```go
// Reply with text
if err := c.Reply("Added: " + args.Text); err != nil {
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

`message.Chain` sends content in order. `sent` contains the sent message identifiers, which you can later use to [edit or delete](../advanced/messaging.md#edit-and-delete) the message.

A Handler can reply multiple times:

```go
func add(c *sdk.CommandContext, args AddArgs) error {
	if err := c.Reply("Saving..."); err != nil {
		return err
	}
	return c.Reply("Added: " + args.Text)
}
```

`Reply` and return-value replies follow the [reply settings](../usage/settings.md#reply-behavior). Only the first configured command reply receives automatic mentions, quotes and prefixes. Event replies, regular Agent conversations and `Stream` still use long-message forwarding.

`Send` and `SendTo` send directly by default. For `c.Send` to the current conversation, `send.Options{ForwardConfig: true}` uses only the platform forwarding threshold. `ReplyConfig: true` also enables command reply settings. Use `send.Options{Mention: true, Quote: true}` for an explicit mention and quote. Check both the receipt and error for a partial multipart send.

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

For cross-session sends and strict segment-index tracking, see [Advanced messaging](../advanced/messaging.md).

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
| `c.Session()` | Chat conversation SID, such as `main:group:-100123` |
| `c.Text()` | Message text |
| `c.IsPrivate()`, `c.IsGroup()` | Whether this is a private or group chat |
| `c.Event()` | Full event, including message ID, timestamp, and raw content |

`c.User()` returns `platform:userID`. `c.Session()` returns the chat conversation SID in `instance:type:chatID[#topic]` format (for example `main:group:-100123#45`), identifying a chat place—distinct from the component's **Wire Session** (the protocol 3.0 connection between a component process and Core). Store them to identify users or send messages to the conversation later.

Track who owns each todo:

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

The terminal chat user is always `console:local`.

## Context by callback

Callback contexts implement `context.Context` and can be passed to SDK clients:

| Callback | Context |
| --- | --- |
| Path commands | `CommandContext` |
| Text matchers and new-message subscriptions | `MessageContext` |
| Regular expressions | `RegexContext` |
| Session events | `EventContext` |
| Account events | `AccountContext` |
| Buttons | `ButtonContext` |
| Rules | `RuleContext` |
| Unary and streaming RPC | `RPCContext` (`Continue` supported on unary RPC) |
| AI Hook | `AgentHookContext` |
| Static and dynamic tasks | `TaskContext` |
| PubSub subscriptions | `SubscriptionContext` |
| Incoming Hook | `BeforeEventContext`, `AccountBeforeEventContext` |
| Outgoing Hooks | `BeforeSendContext`, `AfterSendContext` |
| Continuations | `ContinuationContext` (started from messages, buttons, or unary `RPCContext.Continue`) |

RPC handlers and AI Hooks only read the caller, user, chat SID, and platform ID (`AdapterID()`). They do not send messages directly; return the result to the caller instead. A unary RPC handler can call `RPCContext.Continue` at most once to run asynchronous follow-up work in a `ContinuationContext` after returning successfully (it preserves the call's trusted identity; streaming RPCs do not support it, and returning an error drops the continuation). A continuation started by `RPCContext.Continue` has no incoming event, so `Event()` returns `nil`, and if the call had no inherited chat or actor (such as from a scheduled task), `Reply` and `Wait` are unavailable. Tasks and subscriptions send with explicit targets such as `SendTo`. Use `Wait` inside a continuation (see [Continue from inside a Handler](conversation.md#continue-from-inside-a-handler)). The Context and its bound clients expire when the callback returns.

## Errors

An `error` returned by a Handler is logged. To explain the problem to the user, send a reply:

```go
func done(c *sdk.CommandContext, number int) error {
	if number < 1 {
		return c.Reply("The number starts from 1.")
	}
	slog.Info("item completed", "user", c.User(), "number", number)
	return c.Reply(fmt.Sprintf("Item %d done.", number))
}
```

When callers (such as plugins calling your service) need to distinguish error kinds, create and inspect coded errors with `sdk/errcode` (full list in [Error codes](../reference/errors.md)):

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

## Logging

Use the standard `log/slog` package. Logs written in a handler are attached to the current call automatically, so the admin interface shows them with the other steps of the same command:

```go
slog.Info("item added", "user", c.User())
```

Goroutines started in the callback, including the iterator in `iter.Pull`, inherit the current call automatically. Use `slog` there too. Once the callback returns or is canceled, their logs identify only the component.

Write logs in English. Avoid `fmt.Println`: plugin standard output carries protocol data, so writing to it breaks communication. Terminal chat shows warnings and errors; full logs are stored in `data/logs/`.

Next: [Configuration](config.md).
