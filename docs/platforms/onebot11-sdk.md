---
title: OneBot 11 SDK
description: 在插件中使用 OneBot 11 权限、事件和平台客户端。
---

账号接入见 [OneBot 11](onebot11.md)。平台包位于 `github.com/AlonaBot/alonabot-adapter-onebot11`。

## 平台包

选择同一套组件协议 3 的 Adapter 与主仓版本。将下面的两个版本变量设为配套的标签或提交哈希，再在插件工程执行：

```sh
go get "github.com/AlonaBot/alonabot-adapter-onebot11@${ADAPTER_REV}" "github.com/AlonaBot/AlonaBot@${CORE_REV}"
```

| 包 | 用途 |
| --- | --- |
| `perm` | 群主、群管理员与好友权限 |
| `event` | 平台专属事件 |
| `client` | 绑定当前账号的平台调用 |
| `segment` | 平台消息段 |

## 平台权限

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

| 常量 | 权限 |
| --- | --- |
| `perm.GroupOwner` | 群主 |
| `perm.GroupAdmin` | 群管理员 |
| `perm.PrivateFriend` | 好友私聊 |

## 查询当前群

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

指定其他群时将首参换成 `client.OneBot11.Client(c).To(sid)`。查询当前账号的好友用 `client.GetFriendList(c, client.GetFriendListParams{})`。需要原始 JSON 时调用 `client.GetGroupInfoDef.CallRaw`，先检查错误和结果是否为空，再取 `Raw` 或 `Value`，不要丢弃平台同时返回的部分结果。

## 查询账号操作

```fish
alonabot adapter actions qq
```

按返回的输入 Schema 准备参数，通过 `alonabot adapter call` 联调。通用消息处理见[回复消息](../tutorial/messages.md)。
