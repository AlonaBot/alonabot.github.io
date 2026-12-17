---
title: Telegram SDK
description: Use Telegram permissions, events, and platform actions in plugins.
---

For account setup, see [Telegram](telegram.md). Use the AlonaBot SDK for common commands, messages, and buttons. The Adapter's Go module provides Telegram-specific operations.

## Import platform packages

Use the adapter and Core revisions built for component protocol 3. Replace both revision placeholders with the matching tags or commit hashes before running this command in your plugin module:

```sh
go get "github.com/AlonaBot/alonabot-adapter-telegram@${ADAPTER_REV}" "github.com/AlonaBot/AlonaBot@${CORE_REV}"
```

| Package | Purpose |
| --- | --- |
| `github.com/AlonaBot/alonabot-adapter-telegram/perm` | Group owner and administrator permissions |
| `github.com/AlonaBot/alonabot-adapter-telegram/event` | Platform event declarations |
| `github.com/AlonaBot/alonabot-adapter-telegram/action` | Typed platform actions |

## Platform permissions

```go
import (
    "github.com/AlonaBot/AlonaBot/sdk"
    "github.com/AlonaBot/AlonaBot/sdk/permission"
    "github.com/AlonaBot/alonabot-adapter-telegram/perm"
)

func New() *sdk.Plugin {
    p := sdk.NewPlugin()
    p.Command("owner").Permission(permission.PermissionName(perm.ChatOwner)).
        Handle(func(c *sdk.CommandContext) error { return c.Reply("You own this chat.") })
    return p
}
```

`perm.ChatOwner` represents a group owner, and `perm.ChatAdmin` a group administrator. Use `permission.ChatAdmin` for platform-independent group administration.

## Query chat information

```go
import (
    "github.com/AlonaBot/AlonaBot/sdk"
    tg "github.com/AlonaBot/alonabot-adapter-telegram/action"
)

func chatInfo(c *sdk.CommandContext) error {
    chat, err := tg.GetChat(c, tg.Empty{})
    if err != nil {
        return err
    }
    return c.Reply(chat.Title)
}
```

`tg.GetChat` and `tg.GetChatMemberCount` both accept `tg.Empty{}` but keep distinct platform identifiers. Pass `tg.Telegram.Client(c).To(sid)` for a specific chat. For a message handle use `tg.SetMessageReactionRef(c, ref, params)`: the handle selects the target instead of the current conversation. `tg.GetChatDef.CallRaw` returns the raw JSON alongside the decoded value and any platform error.

## Query account operations

```fish
alonabot adapter actions main
```

The result lists the current account's operation names and input schemas. Use it to check platform call arguments. See [Test plugins on a platform](development.md).
