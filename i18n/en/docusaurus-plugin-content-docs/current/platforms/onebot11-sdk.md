---
title: OneBot 11 SDK
description: Use OneBot 11 permissions, extension events, native segments, and typed platform actions in plugins.
---

For account setup, see [OneBot 11](onebot11.md). Platform packages live in `github.com/AlonaBot/alonabot-adapter-onebot11`.

## Platform packages

Use the adapter and Core releases built for component protocol 3 (`v0.7.0` below; replace `v0.7.0` with matching commit hashes when tracking an untagged revision):

```sh
go get github.com/AlonaBot/alonabot-adapter-onebot11@v0.7.0 github.com/AlonaBot/AlonaBot@v0.7.0
```

| Package | Purpose |
| --- | --- |
| `perm` | Group owner, administrator, and friend permissions |
| `event` | Platform extension events (pokes, bans, join requests, etc.) |
| `message` | Platform-specific segments (faces, mention-all, cards, etc.) |
| `action` | Typed platform actions and explicit cross-session calls |

## Platform permissions

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/alonabot-adapter-onebot11/perm"
)

func registerOneBotCommands(p *sdk.Plugin) {
	p.Command("owner").Permission(permission.Named(perm.GroupOwner)).
		Handle(func(c *sdk.CommandContext) error {
			return c.Reply("You own this group.")
		})
}
```

| Constant | Permission |
| --- | --- |
| `perm.GroupOwner` | Group owner (implies `GroupAdmin`) |
| `perm.GroupAdmin` | Group administrator (implies `chat_admin`) |
| `perm.PrivateFriend` | Private chat with a friend |

## Platform events and segments

Pass exported event declarations from `event` to `p.On` (chat events) or `p.OnAccount` (account events), and build native segments such as QQ faces or mention-all with `message`:

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	obevent "github.com/AlonaBot/alonabot-adapter-onebot11/event"
	obmessage "github.com/AlonaBot/alonabot-adapter-onebot11/message"
)

func registerOneBotEventsAndSegments(p *sdk.Plugin) {
	p.On(obevent.Poke).Handle(func(c *sdk.EventContext, e *obevent.Target) error {
		return c.Reply("Don't poke "+e.TargetID, obmessage.Face("178"))
	})

	p.Command("announce").Handle(func(c *sdk.CommandContext) error {
		_, err := c.Send(message.Chain{
			obmessage.AtAll(),
			message.Text(" Maintenance starts in 5 minutes."),
		})
		return err
	})
}
```

Common extension events include `obevent.Poke`, `obevent.GroupBan`, `obevent.GroupAdmin`, `obevent.GroupUpload`, `obevent.FriendRequest`, and `obevent.GroupRequest`. Common segments include `obmessage.Face`, `obmessage.AtAll`, `obmessage.Share`, `obmessage.Music`, `obmessage.CustomMusic`, `obmessage.Location`, and `obmessage.ForwardRef`. Each function takes its values directly, for example `obmessage.Music("qq", "123")`. For segments without a dedicated function, use `obmessage.Raw("poke", data)`, where `data` is the JSON text of the segment's `data` object.

## Platform actions, `To(sid)`, and `CallRaw`

Pass `c` directly to target the current conversation or account. For another group, wrap `c` with `action.OneBot11.Client(c).To(sid)`. To keep the original JSON body even when an error occurs, call `*Def.CallRaw` and check both `res != nil` and `err`:

```go
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/alonabot-adapter-onebot11/action"
)

func groupName(c *sdk.CommandContext) error {
	group, err := action.GetGroupInfo(c, action.GetGroupInfoParams{NoCache: true})
	if err != nil {
		return err
	}
	return c.Reply(group.GroupName)
}

func otherGroupName(c *sdk.CommandContext, groupID string) error {
	sid := message.SID("qq", message.ChatGroup, groupID, "")
	target := action.OneBot11.Client(c).To(sid)
	group, err := action.GetGroupInfo(target, action.GetGroupInfoParams{NoCache: true})
	if err != nil {
		return err
	}
	return c.Reply(group.GroupName)
}

func rawGroupInfo(c *sdk.CommandContext) error {
	res, err := action.GetGroupInfoDef.CallRaw(c, action.GetGroupInfoParams{NoCache: true})
	if res != nil {
		slog.Info("raw group response", "bytes", len(res.Raw), "name", res.Value.GroupName)
	}
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("%s (%d members)", res.Value.GroupName, res.Value.MemberCount))
}
```

To read the active account's friend list, call `action.GetFriendList(c, action.GetFriendListParams{})`.

## Read group history

Only OneBot 11 provides `get_group_msg_history`, and it works only in groups. Omit `MessageID` to start with the latest message. This command handler requests the last 20 messages in the current group and replies with the number returned.

```go
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/alonabot-adapter-onebot11/action"
)

func groupHistory(c *sdk.CommandContext) error {
	page, err := action.GetGroupMessageHistory(c, action.GetGroupMessageHistoryParams{Count: 20})
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("Messages: %d", len(page.Messages)))
}
```

To read older messages, find the earliest message on the page by `Time` and pass its `MessageID` as a string in the next request. Message IDs can be negative, so their size does not show their order. The next page may include the starting message: remove duplicates by message ID, and stop when a page has no new messages.

For long-term storage, receive messages with `p.OnMessage()` and write them to [your plugin’s database](../tutorial/storage.md).

To inspect all available operations and input schemas on a running account, see [Query account capabilities](index.md#query-account-capabilities). For unified messaging, see [Replying to messages](../tutorial/messages.md).
