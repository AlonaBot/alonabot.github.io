---
title: OneBot 11 SDK
description: 在插件中使用 OneBot 11 权限、扩展事件、专有消息段与类型化平台客户端。
---

账号接入见 [OneBot 11](onebot11.md)。平台包位于 `github.com/AlonaBot/alonabot-adapter-onebot11`。

## 平台包

选择同一套组件协议 3 的 Adapter 与主仓版本（下方以 `v0.7.0` 为例；如跟踪开发提交，替换为配套提交哈希），在插件工程执行：

```sh
go get github.com/AlonaBot/alonabot-adapter-onebot11@v0.7.0 github.com/AlonaBot/AlonaBot@v0.7.0
```

| 包 | 用途 |
| --- | --- |
| `perm` | 群主、群管理员与好友权限 |
| `event` | 平台扩展事件（戳一戳、禁言、入群申请等） |
| `message` | 平台专有消息段（表情、全体成员、卡片等） |
| `action` | 类型化平台动作与跨会话调用 |

## 平台权限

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

| 常量 | 权限 |
| --- | --- |
| `perm.GroupOwner` | 群主（隐含 `GroupAdmin`） |
| `perm.GroupAdmin` | 群管理员（隐含 `chat_admin`） |
| `perm.PrivateFriend` | 好友私聊 |

## 平台事件与消息段

直接将 `event` 包导出的事件声明传给 `p.On`（会话事件）或 `p.OnAccount`（账号事件）；通过 `message` 包构造 QQ 表情、全体成员提及等专有消息段：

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

常用扩展事件包括 `obevent.Poke`、`obevent.GroupBan`、`obevent.GroupAdmin`、`obevent.GroupUpload`、`obevent.FriendRequest`、`obevent.GroupRequest`；常用消息段包括 `obmessage.Face`、`obmessage.AtAll`、`obmessage.Share`、`obmessage.Music`、`obmessage.CustomMusic`、`obmessage.Location`、`obmessage.ForwardRef`。各函数直接接收参数，例如 `obmessage.Music("qq", "123")`；没有对应函数的消息段用 `obmessage.Raw("poke", data)` 发送，`data` 是该段 `data` 对象的 JSON 文本。

## 平台动作、`To(sid)` 与 `CallRaw`

直接传 `c` 调用当前会话或当前账号的动作；指定其他群时将首参换成 `action.OneBot11.Client(c).To(sid)`；需要原始 JSON 或在出错时保留平台返回体时，调用对应 `*Def.CallRaw` 并同时检查 `res != nil` 与 `err`：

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

查询当前账号的好友列表可用 `action.GetFriendList(c, action.GetFriendListParams{})`。

## 读取群历史

目前只有 OneBot 11 提供 `get_group_msg_history`，仅限群聊。省略 `MessageID` 时从最新消息开始。下面的命令处理器查询当前群最近 20 条消息，回复实际返回的条数。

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

要读取更早的消息，按 `Time` 找到本页最早的一条，把它的 `MessageID` 转成字符串填入下一次请求。消息 ID 可能是负数，不能按大小判断先后。下一页可能包含起点那条消息，请按消息 ID 去重；没有新消息时停止。

插件要长期保存消息时，用 `p.OnMessage()` 接收消息，再写入[插件自己的数据库](../tutorial/storage.md)。

查看运行中账号的全部操作与输入 Schema，见[查询账号能力](index.md#查询账号能力)；通用消息处理见[回复消息](../tutorial/messages.md)。
