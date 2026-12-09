---
title: Text matching and events
description: Trigger Handlers from message content and handle platform events.
---

Text matchers trigger Handlers from message content. Event subscriptions handle new messages, member joins, deletions, and other platform events.

## Match content

```go
	p.FullMatch("hello", "hi").IgnoreCase().
		Handle(func(c *sdk.MessageContext) error {
			return c.Reply("Hello!")
		})
```

```text
> Hi
Hello!
```

| Method | Trigger |
| --- | --- |
| `p.FullMatch("a", "b")` | Message equals one of the values |
| `p.Keyword("a", "b")` | Message contains one of the values |
| `p.StartsWith("a", "b")` | Message starts with one of the values |
| `p.EndsWith("a", "b")` | Message ends with one of the values |
| `p.Regex(expr)` | Message matches the regular expression |

Add `.IgnoreCase()` for case-insensitive matching. Read text with `c.Text()`.

### Regular expressions

`c.Match()` returns the matches: index 0 is the full match, followed by captured groups:

```go
	p.Regex(`^remind me in (\d+) minutes$`).
		Handle(func(c *sdk.RegexContext) error {
			return c.Reply("OK, in " + c.Match()[1] + " minutes.")
		})
```

```text
> remind me in 10 minutes
OK, in 10 minutes.
```

Patterns use Go's standard `regexp` syntax.

## Handle every message

```go
p.OnMessage().Rule(rule.NotCommand()).
    Handle(func(c *sdk.MessageContext) error {
        return c.Reply("You said: " + c.Text())
    })
```

```text
> good morning
You said: good morning
```

`p.OnMessage()` registers a Handler for new messages. Use `c.Text()` for text or `c.Event()` for the full event.

`rule.NotCommand()` excludes messages handled as commands, preventing `/todo list` from being echoed.

### Messages addressed to the bot

Set `event.MessageFilter{ToMe: true}` to handle private messages, mentions, and replies to the bot:

```go
p.OnMessage().Filter(event.MessageFilter{ToMe: true}).
    Rule(rule.NotCommand()).Handle(chat)
```

## Other events

| Event | Trigger | Second parameter type |
| --- | --- | --- |
| `event.MessageCreated` | New message | `*message.CreatedPayload` |
| `event.MessageEdited` | Edited message | `*message.EditedPayload` |
| `event.MessageDeleted` | Deleted message | `*message.DeletedPayload` |
| `event.MemberJoined` | Member joins | `*message.MemberPayload` |
| `event.MemberLeft` | Member leaves | `*message.MemberPayload` |
| `event.ReactionAdded` | Reaction added | `*message.ReactionAddedPayload` |
| `event.BotOnline`, `event.BotOffline` | Bot account goes online or offline | `*message.BotOnlinePayload`, `*message.BotOfflinePayload` |

Register session events with `p.On(event)`. The Handler takes `*sdk.EventContext` and an optional payload. Register online, offline, and menu-ready account events with `p.OnAccount(event)` and use `*sdk.AccountContext`.

Welcome a new member:

```go
	p.On(event.MemberJoined).
		Handle(func(c *sdk.EventContext, e *message.MemberPayload) error {
			return c.Reply("Welcome!", message.Mention(e.MemberExternalUserID))
		})
```

Events depend on platform notifications. For example, a platform that does not report edits will never invoke `event.MessageEdited` Handlers.

## Route IDs

Handlers for the same event share a default route ID. Duplicate IDs fail startup. Assign distinct identifiers with `.ID(...)`:

```go
p.OnMessage().ID("log").Handle(logMessage)
p.OnMessage().ID("chat").Filter(event.MessageFilter{ToMe: true}).Handle(chat)
```

Management uses route IDs to distinguish Handlers. Omit `.ID(...)` when the default is already unique.

## Platform-specific events

Platforms can define additional events. Declare the struct agreed with the platform:

```go
type Poke struct {
    TargetID string `json:"target_id"`
}

var poke = event.Event[Poke]("example.poke", 1)

func registerPoke(p *sdk.Plugin) {
    p.On(poke).Handle(func(c *sdk.EventContext, e *Poke) error {
        return c.Reply("Don't poke me!")
    })
}
```

The Adapter defines event names, versions, and fields. Consult its documentation.
