---
title: Telegram SDK
description: 在插件中使用 Telegram 权限、事件与平台动作。
---

账号接入见 [Telegram](telegram.md)。通用命令、消息与按钮使用 AlonaBot SDK；Telegram 专属操作由 Adapter 的 Go module 提供。

## 导入平台包

选择同一套组件协议 3 的 Adapter 与主仓版本。将下面的两个版本变量设为配套的标签或提交哈希，再在插件工程执行：

```sh
go get "github.com/AlonaBot/alonabot-adapter-telegram@${ADAPTER_REV}" "github.com/AlonaBot/AlonaBot@${CORE_REV}"
```

| 包 | 用途 |
| --- | --- |
| `github.com/AlonaBot/alonabot-adapter-telegram/perm` | 群主与管理员权限 |
| `github.com/AlonaBot/alonabot-adapter-telegram/event` | 平台事件声明 |
| `github.com/AlonaBot/alonabot-adapter-telegram/action` | 类型化平台动作 |

## 平台权限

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

`perm.ChatOwner` 表示群主，`perm.ChatAdmin` 表示群管理员。通用群管理权限使用 `permission.ChatAdmin`。

## 查询聊天信息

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

`tg.GetChat` 与 `tg.GetChatMemberCount` 都接收 `tg.Empty{}`，但平台标识独立。指定会话时把首参换成 `tg.Telegram.Client(c).To(sid)`。若已取得消息句柄，使用 `tg.SetMessageReactionRef(c, ref, params)`，目标随句柄选择，不沿用当前会话。`tg.GetChatDef.CallRaw` 可同时取得原始 JSON、解码值及平台错误。

## 查询账号操作

```fish
alonabot adapter actions main
```

结果列出当前账号的操作名称与输入 Schema，用于确认平台调用参数。联调流程见[在平台上联调插件](development.md)。
