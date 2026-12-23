---
title: Telegram SDK
description: Use Telegram permissions, extension events, HTML messages, and typed platform actions in plugins.
---

For account setup, see [Telegram](telegram.md). Use the AlonaBot SDK for common commands, messages, and buttons; the Adapter Go module exposes Telegram-specific features.

## Import platform packages

Use the adapter and Core releases built for component protocol 3 (`v0.6.0` below; replace `v0.6.0` with matching commit hashes when tracking an untagged revision):

```sh
go get github.com/AlonaBot/alonabot-adapter-telegram@v0.6.0 github.com/AlonaBot/AlonaBot@v0.6.0
```

| Package | Purpose |
| --- | --- |
| `github.com/AlonaBot/alonabot-adapter-telegram/perm` | Group owner and administrator permissions |
| `github.com/AlonaBot/alonabot-adapter-telegram/event` | Platform extension event declarations |
| `github.com/AlonaBot/alonabot-adapter-telegram/action` | Typed platform actions and message-ref helpers |
| `github.com/AlonaBot/alonabot-adapter-telegram/message` | Telegram HTML segment |

## Platform permissions

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/alonabot-adapter-telegram/perm"
)

func registerTelegramCommands(p *sdk.Plugin) {
	p.Command("owner").Permission(permission.PermissionName(perm.ChatOwner)).
		Handle(func(c *sdk.CommandContext) error {
			return c.Reply("You own this chat.")
		})
}
```

`perm.ChatOwner` identifies the chat owner and `perm.ChatAdmin` identifies a Telegram chat admin. Use `permission.ChatAdmin` for platform-independent group administration.

## Platform events

Pass exported event declarations from `event` to `p.On` to handle Telegram service messages:

```go
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	tgevent "github.com/AlonaBot/alonabot-adapter-telegram/event"
)

func registerTelegramEvents(p *sdk.Plugin) {
	p.On(tgevent.MessagePinned).Handle(func(c *sdk.EventContext, e *tgevent.MessagePinnedPayload) error {
		return c.Reply("Pinned message #" + e.MessageID)
	})

	p.On(tgevent.ForumTopicCreated).Handle(func(c *sdk.EventContext, e *tgevent.ForumTopicCreatedPayload) error {
		return c.Reply(fmt.Sprintf("New topic: %s", e.Name))
	})
}
```

Other exported events include `tgevent.ForumTopicEdited`, `tgevent.ForumTopicClosed`, `tgevent.ForumTopicReopened`, `tgevent.ChatTitleChanged`, and `tgevent.ChatMigrated`.

## HTML messages

Use `tgmessage.HTML` for expandable quotes, spoilers, and formatted media captions:

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	tgmessage "github.com/AlonaBot/alonabot-adapter-telegram/message"
)

func sendClip(c *sdk.CommandContext) error {
	_, err := c.Send(message.Chain{
		message.VideoURL("https://example.com/clip.mp4"),
		tgmessage.HTML("<b>Title</b>\n<blockquote expandable>A long body</blockquote>"),
	})
	return err
}
```

Directly after an image, video, voice message, or file, it becomes the caption; in an album, it is attached to the first item. Anywhere else, it is sent as a separate message. `c.Edit` also accepts `HTML`.

The content is submitted verbatim as [Telegram HTML](https://core.telegram.org/bots/api#html-style). Escape external text with `html.EscapeString` first. Sending it to another platform returns `UNSUPPORTED`.

## Platform actions, `To(sid)`, message refs, and `CallRaw`

Pass `c` directly to target the active chat, wrap `c` with `tg.Telegram.Client(c).To(sid)` for another chat, use `tg.SetMessageReactionRef` when operating on a message handle (the ref selects both chat and message ID), and use `*Def.CallRaw` to retain the raw JSON alongside any error:

```go
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	tg "github.com/AlonaBot/alonabot-adapter-telegram/action"
)

func chatInfo(c *sdk.CommandContext) error {
	chat, err := tg.GetChat(c, tg.Empty{})
	if err != nil {
		return err
	}
	return c.Reply(chat.Title)
}

func otherChatMemberCount(c *sdk.CommandContext, groupID string) error {
	sid := message.SID("main", message.ChatGroup, groupID, "")
	count, err := tg.GetChatMemberCount(tg.Telegram.Client(c).To(sid), tg.Empty{})
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("%d members", count))
}

func thumbsUpIncoming(c *sdk.CommandContext) error {
	_, err := tg.SetMessageReactionRef(c, c.Event().Ref(), tg.SetMessageReactionParams{
		Reaction: []tg.Reaction{{Type: "emoji", Emoji: "👍"}},
	})
	return err
}

func rawChatInfo(c *sdk.CommandContext) error {
	res, err := tg.GetChatDef.CallRaw(c, tg.Empty{})
	if res != nil {
		slog.Info("raw telegram chat", "bytes", len(res.Raw), "title", res.Value.Title)
	}
	if err != nil {
		return err
	}
	return c.Reply(res.Value.Title)
}
```

Message-handle helpers also include `tg.PinChatMessageRef` and `tg.UnpinChatMessageRef`.

To inspect all available operations and input schemas on a running account, see [Query account capabilities](index.md#query-account-capabilities). For live testing, see [Test plugins on a platform](development.md).
