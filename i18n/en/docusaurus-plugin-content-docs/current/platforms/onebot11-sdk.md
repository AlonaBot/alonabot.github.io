---
title: OneBot 11 SDK
description: Use OneBot 11 permissions, events, and platform clients in plugins.
---

For account setup, see [OneBot 11](onebot11.md). Platform packages live in `github.com/AlonaBot/alonabot-adapter-onebot11`.

## Platform packages

Use the adapter and Core revisions built for component protocol 3. Replace both revision placeholders with the matching tags or commit hashes before running this command in your plugin module:

```sh
go get "github.com/AlonaBot/alonabot-adapter-onebot11@${ADAPTER_REV}" "github.com/AlonaBot/AlonaBot@${CORE_REV}"
```

| Package | Purpose |
| --- | --- |
| `perm` | Group owner, administrator, and friend permissions |
| `event` | Platform-specific events |
| `client` | Platform calls bound to the current account |
| `segment` | Platform message segments |

## Platform permissions

```go
import (
    "github.com/AlonaBot/AlonaBot/sdk"
    "github.com/AlonaBot/AlonaBot/sdk/permission"
    "github.com/AlonaBot/alonabot-adapter-onebot11/perm"
)

func New() *sdk.Plugin {
    p := sdk.NewPlugin()
    p.Command("owner").Permission(permission.PermissionName(perm.GroupOwner)).
        Handle(func(c *sdk.CommandContext) error { return c.Reply("You own this group.") })
    return p
}
```

| Constant | Permission |
| --- | --- |
| `perm.GroupOwner` | Group owner |
| `perm.GroupAdmin` | Group administrator |
| `perm.PrivateFriend` | Private chat with a friend |

## Query the current group

```go
import (
    "github.com/AlonaBot/AlonaBot/sdk"
    "github.com/AlonaBot/alonabot-adapter-onebot11/client"
)

func groupName(c *sdk.CommandContext) error {
    group, err := client.GetGroupInfo(c, client.GetGroupInfoParams{NoCache: true})
    if err != nil {
        return err
    }
    return c.Reply(group.GroupName)
}
```

For another group pass `client.OneBot11.Client(c).To(sid)` as the first argument. To read the current account’s friends use `client.GetFriendList(c, client.GetFriendListParams{})`. `client.GetGroupInfoDef.CallRaw` preserves the original JSON and any partial result. Check both the error and whether the result is nil.

## Query account operations

```fish
alonabot adapter actions qq
```

Prepare arguments using the returned input schema and test with `alonabot adapter call`. For unified messaging, see [Replying to messages](../tutorial/messages.md).
