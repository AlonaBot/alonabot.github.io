---
title: Text matching and events
description: Trigger handlers from message content and subscribe to chat, account, and platform extension events.
---

Text matchers trigger handlers without a command prefix. Event subscriptions handle incoming messages, membership changes, deletions, account online/offline notices, and platform extension events.

## Match content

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

| Method | Trigger |
| --- | --- |
| `p.FullMatch("a", "b")` | Message equals one of the values |
| `p.Keyword("a", "b")` | Message contains one of the values |
| `p.StartsWith("a", "b")` | Message starts with one of the values |
| `p.EndsWith("a", "b")` | Message ends with one of the values |
| `p.Regex(expr)` | Matches Go `regexp` (`c.Match()[0]` is full match, `[1:]` are capture groups) |

Chain `.IgnoreCase()` for case-insensitive matching; read the message text with `c.Text()`.

## Handle every message

Use `p.OnMessage()` or `s.OnMessage()` to subscribe to new messages. Set `.Permission(...)` and `.Priority(...)` on the event route. `rule.NotCommand()` skips consumed commands, `ChatTypes` filters by chat type, and `ToMe` selects private messages, mentions and replies to the bot.

Listeners receive messages that reach the event stage. `OnMessage` subscriptions do not emit `command.invoked` or increment command counts in WebUI. Use [BeforeEvent](hooks.md#before-processing-beforeevent) to process content before commands and Agent.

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

Multiple handlers on the same event share a default route ID and fail startup unless distinguished with `.ID(...)`.

## Chat and account events

| Event | Trigger | Payload type | Registration |
| --- | --- | --- | --- |
| `event.MessageCreated` | New message | `*message.CreatedPayload` | `p.On` |
| `event.MessageEdited` | Message edited | `*message.EditedPayload` | `p.On` |
| `event.MessageDeleted` | Message deleted | `*message.DeletedPayload` | `p.On` |
| `event.MemberJoined`, `event.MemberLeft` | Member joins or leaves | `*message.MemberPayload` | `p.On` |
| `event.ReactionAdded` | Reaction added | `*message.ReactionAddedPayload` | `p.On` |
| `event.BotOnline`, `event.BotOffline` | Account online or offline | `*message.BotOnlinePayload`, `*message.BotOfflinePayload` | `p.OnAccount` |
| `event.CommandMenuReady` | Manual menu ready | `*message.CommandMenuReadyPayload` | `p.OnAccount` |

Chat events receive `*sdk.EventContext`. Account events receive `*sdk.AccountContext` (no default chat—use `c.SendTo` for outbound messages):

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

Events unsupported by a platform are never emitted.

## Platform-specific events

Subscribe to platform extension events using the Adapter's exported event variables or by declaring `event.Chat[T](name, version)`:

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

For official platform events, see [Telegram SDK](../platforms/telegram-sdk.md) and [OneBot 11 SDK](../platforms/onebot11-sdk.md).
