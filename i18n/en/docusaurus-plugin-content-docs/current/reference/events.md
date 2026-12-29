---
title: Events, permissions, and identifiers
description: Standard events, permissions, and identifier formats.
---

## Events

| Constant | Name | Trigger | Payload type |
| --- | --- | --- | --- |
| `event.MessageCreated` | `message.created` | New message | `*message.CreatedPayload` |
| `event.MessageEdited` | `message.edited` | Edited message | `*message.EditedPayload` |
| `event.MessageDeleted` | `message.deleted` | Deleted message | `*message.DeletedPayload` |
| `event.ButtonClicked` | `button.clicked` | Button click; usually handled by [`OnButton`](../advanced/buttons.md) | `*message.ButtonClickedPayload` |
| `event.MemberJoined` | `member.joined` | Member joins | `*message.MemberPayload` |
| `event.MemberLeft` | `member.left` | Member leaves | `*message.MemberPayload` |
| `event.ReactionAdded` | `reaction.added` | Reaction added | `*message.ReactionAddedPayload` |
| `event.BotOnline` | `bot.online` | Account goes online | `*message.BotOnlinePayload` |
| `event.BotOffline` | `bot.offline` | Account goes offline | `*message.BotOfflinePayload` |
| `event.CommandMenuReady` | `bot.command_menu_ready` | Account's command menu can be written | `*message.CommandMenuReadyPayload` |
| `event.CommandInvoked` | `command.invoked` | Records the outcome of an invocation, including policy denials | `*message.CommandInvokedPayload` |

`CommandInvokedPayload` carries `PluginID`, `RouteID`, `CommandName`, `Result` (`message.CommandOK`, `message.CommandError`, or `message.CommandDenied`), and elapsed Handler runtime in milliseconds (`DurationMS`). When policy denies a command before the Handler runs, `DurationMS` is `0`; a Handler returning `PERMISSION_DENIED` also reports `message.CommandDenied` with the measured runtime. Command arguments and chat text are omitted.

```go
p.On(event.CommandInvoked).ID("command.audit").
	Handle(func(c *sdk.EventContext, e *message.CommandInvokedPayload) error {
		slog.Info("command invoked",
			"plugin", e.PluginID,
			"route", e.RouteID,
			"command", e.CommandName,
			"result", e.Result,
			"duration_ms", e.DurationMS,
			"user", c.User(),
			"session", c.Session(),
		)
		return nil
	})
```

Use `On` for session events, `OnMessage` for new messages, `OnAccount` for account events, and `OnButton` for issued button actions. See [Text matching and events](../advanced/matching.md). Platform events are covered in [Telegram SDK](../platforms/telegram-sdk.md) and [OneBot 11 SDK](../platforms/onebot11-sdk.md).

`message.Event.Source` has type `message.EventSource`. `message.SourceAdapter` identifies platform events and `message.SourceScheduler` identifies scheduler events.

### New message payload

```go
type CreatedPayload struct {
	PlatformMessageID string         // Platform message ID
	Chain             message.Chain  // Message content
	ToMe              bool           // Addressed to the bot
}
```

`ToMe` is `true` for private messages, mentions, and replies to the bot.

## Context methods

Methods vary by [callback context](../tutorial/messages.md#context-by-callback).

| Method | Result |
| --- | --- |
| `c.User()` | Triggering user; empty for calls without a user, such as tasks |
| `c.Session()` | Trusted default chat SID (for example `main:group:-100123456`), or `""` when there is no chat |
| `c.Instance()` | Receiving or inherited default Adapter instance ID, or `""` when there is no target |
| `c.AdapterID()` | Platform ID of the receiving or inherited default Adapter (for example `telegram`), or `""` when there is no target |
| `c.Caller()` | Direct caller's plugin ID (available in service, hook, visibility, availability, and tool callbacks); `""` for a direct Core call |
| `c.Text()` | Message text |
| `c.Event()` | Full event |
| `c.GetSegments[T]()` | Copies of matching segments of type `T` from the current message in order (fetches unexpanded forwards or references on demand) |
| `c.MessageFormats(sid)` | Outbound message formats, platform extensions, and composition rules supported by the target chat SID |
| `c.ChatType()`, `c.IsPrivate()`, `c.IsGroup()` | Chat type from the current event or inherited by an RPC call. Without an inbound event, it is `message.ChatUnspecified` |
| `c.Has(permission)` | Permission check |
| `c.Config()` | Configuration |
| `c.T(key, ...)` | Text in the current user's language |
| `c.Match()` | Full match and captures in `RegexContext` or `RuleContext` |
| `c.Reply(...)`, `c.Send(...)`, `c.SendTo(...)` | Send messages |
| `c.Edit(...)`, `c.Delete(...)` | Edit or delete |
| `c.Stream(...)` | Stream output |
| `c.Continue(fn)` | Schedule a follow-up continuation callback after an event or unary RPC Handler succeeds |
| `c.Wait(duration)` | Wait for the user's next message in `ContinuationContext` |
| `c.StopPropagation()` | Stop later Handlers |

`c` implements `context.Context`; pass it to `kv.Set(c, ...)`, `db.QueryContext(c, ...)`, and similar APIs.

Use `c` only while its Handler runs. Background goroutines need their own context.

## Permissions

| Constant | Name | Meaning |
| --- | --- | --- |
| `permission.Anyone` | | Any source |
| `permission.User` | `user` | Platform-verified user |
| `permission.Admin` | `admin` | Bot administrator |
| `permission.ChatAdmin` | `chat_admin` | Current group administrator or owner |

See [Telegram SDK](../platforms/telegram-sdk.md) and [OneBot 11 SDK](../platforms/onebot11-sdk.md) for platform constants.

## Identifier formats

User, session, and message identifiers are strings suitable for database storage.

| Identifier | Format | Example | Read | Construct |
| --- | --- | --- | --- | --- |
| User | `platform:userID` | `telegram:123456789` | `c.User()` | `message.UID(platform, userID)` |
| Session | `instance:type:chatID` | `main:group:-100123456` | `c.Session()` | `message.SID("main", message.ChatGroup, "-100123456", "")` |
| Topic | `instance:type:chatID#topicID` | `main:group:-100123456#42` | `c.Session()` | `message.SID("main", message.ChatGroup, "-100123456", "42")` |
| Message | `session/messageID` | `main:group:-100123456/789` | `sent.Ref()`, `c.Event().Ref()` | `message.Ref(sid, id)` |

Always build and parse identifiers with `message.UID`, `message.SID`, `message.Ref`, and their `Parse*` counterparts so special characters are escaped safely (malformed strings return `errcode.InvalidArgument`):

```go
// Build and parse a user identifier
uid := message.UID("telegram", "123456789")
adapterID, externalUserID, err := message.ParseUID(uid)
if err != nil {
	return err
}

// Build and parse a conversation identifier (with topic)
sid := message.SID("main", message.ChatGroup, "-100123456", "42")
instance, chatType, chatID, topicID, err := message.ParseSID(sid)
if err != nil {
	return err
}

// Build and parse a message reference
ref := message.Ref(sid, "789")
parsedSID, platformMsgID, err := message.ParseRef(ref)
if err != nil {
	return err
}
_, _, _, _, _, _, _, _ = adapterID, externalUserID, instance, chatType, chatID, topicID, parsedSID, platformMsgID
```

## Message content

`message.Chain` contains segments. Constructors:

| Function | Segment |
| --- | --- |
| `message.Text(s)` | Text |
| `message.ImageURL(url)`, `message.Image(source)` | Image |
| `message.VideoURL(url)` | Video |
| `message.VoiceURL(url)` | Voice |
| `message.FileURL(url, filename)`, `message.File(source, filename)` | File |
| `message.Mention(userID)` | Mention; use the platform user ID without its platform prefix |
| `message.Quote(reference)` | Quoted message |
| `message.Buttons(rows...)` | Buttons |
| `message.Forward(...)` | Merged forward |

`chain.Text()` concatenates text segments.
