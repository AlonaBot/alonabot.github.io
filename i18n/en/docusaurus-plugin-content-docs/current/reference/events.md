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

`CommandInvokedPayload` contains the plugin ID (`PluginID`), route ID (`RouteID`), command name (`CommandName`), outcome (`Result`), and elapsed Handler call time in milliseconds (`DurationMS`). When policy denies the command before the Handler runs, `DurationMS` is 0. A Handler that returns `PERMISSION_DENIED` also produces a `denied` result, with the measured call time. The payload omits command arguments and chat content.

Use `On` for session events, `OnMessage` for new messages, `OnAccount` for account events, and `OnButton` for issued button actions. See [Text matching and events](../advanced/matching.md). Platform events are covered in [Telegram SDK](../platforms/telegram-sdk.md) and [OneBot 11 SDK](../platforms/onebot11-sdk.md).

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
| `c.Session()` | Current session, or an empty string |
| `c.Instance()` | Receiving bot account name |
| `c.Text()` | Message text |
| `c.Event()` | Full event |
| `c.ChatType()`, `c.IsPrivate()`, `c.IsGroup()` | Chat type from the current event or inherited by a RPC call. Without an inbound event, it is `message.ChatUnspecified` |
| `c.Has(permission)` | Permission check |
| `c.Config()` | Configuration |
| `c.Logger()` | Logger |
| `c.T(key, ...)` | Text in the current user's language |
| `c.Match()` | Full match and captures in `RegexContext` |
| `c.Reply(...)`, `c.Send(...)`, `c.SendTo(...)` | Send messages |
| `c.Edit(...)`, `c.Delete(...)` | Edit or delete |
| `c.Stream(...)` | Stream output |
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

Parse with `message.ParseUID`, `message.ParseSID`, and `message.ParseRef`. These helpers handle escaping of special characters.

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
