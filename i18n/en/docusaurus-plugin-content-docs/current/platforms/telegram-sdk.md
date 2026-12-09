---
title: Telegram SDK
description: Use Telegram permissions, events, and platform actions in plugins.
---

For account setup, see [Telegram](telegram.md). Use the AlonaBot SDK for common commands, messages, and buttons. The Adapter's Go module provides Telegram-specific operations.

## Import platform packages

Add Telegram Adapter `v0.5.0` to your plugin module.

```sh
go get github.com/AlonaBot/alonabot-adapter-telegram@v0.5.0 github.com/AlonaBot/AlonaBot@v0.6.0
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
    chat, err := tg.GetChat(c, c.Session())
    if err != nil {
        return err
    }
    return c.Reply(chat.Title)
}
```

The same package provides member management, pinning, and reactions. Message actions take a message handle that determines the account. Pass a SID containing the instance name to chat actions, or the instance name itself to account actions.

## Query account operations

```fish
alonabot adapter actions main
```

The result lists the current account's operation names and input schemas. Use it to check platform call arguments. See [Test plugins on a platform](development.md).
