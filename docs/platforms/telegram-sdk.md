---
title: Telegram SDK
description: 在插件中使用 Telegram 权限、扩展事件、HTML 消息与类型化平台动作。
---

账号接入见 [Telegram](telegram.md)。通用命令、消息与按钮使用 AlonaBot SDK；Telegram 专属能力由 Adapter 的 Go module 提供。

## 导入平台包

选择同一套组件协议 3 的 Adapter 与主仓版本（下方以 `v0.6.0` 为例；如跟踪开发提交，替换为配套提交哈希），在插件工程执行：

```sh
go get github.com/AlonaBot/alonabot-adapter-telegram@v0.6.0 github.com/AlonaBot/AlonaBot@v0.6.0
```

| 包 | 用途 |
| --- | --- |
| `github.com/AlonaBot/alonabot-adapter-telegram/perm` | 群主与管理员权限 |
| `github.com/AlonaBot/alonabot-adapter-telegram/event` | 平台扩展事件声明 |
| `github.com/AlonaBot/alonabot-adapter-telegram/action` | 类型化平台动作与消息句柄辅助函数 |
| `github.com/AlonaBot/alonabot-adapter-telegram/message` | Telegram HTML 消息段 |

## 平台权限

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

`perm.ChatOwner` 表示群主，`perm.ChatAdmin` 表示群管理员；跨平台通用群管理权限使用 `permission.ChatAdmin`。

## 平台事件

直接将 `event` 包导出的事件声明传给 `p.On` 订阅 Telegram 服务消息：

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

其余可用事件包括 `tgevent.ForumTopicEdited`、`tgevent.ForumTopicClosed`、`tgevent.ForumTopicReopened`、`tgevent.ChatTitleChanged` 与 `tgevent.ChatMigrated`。

## HTML 消息

折叠引用、剧透和带格式的媒体说明用 `tgmessage.HTML` 发送：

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
		tgmessage.HTML("<b>标题</b>\n<blockquote expandable>很长的正文</blockquote>"),
	})
	return err
}
```

紧跟在图片、视频、语音或文件后面时作为说明，相册挂在首项；其他位置单独发送一条消息。`c.Edit` 同样接受 `HTML`。

内容按 [Telegram HTML](https://core.telegram.org/bots/api#html-style) 原样提交，外部文字先用 `html.EscapeString` 转义。发往其他平台时返回 `UNSUPPORTED`。

## 平台动作、`To(sid)`、消息句柄与 `CallRaw`

直接传 `c` 调用当前会话动作；指定其他会话时用 `tg.Telegram.Client(c).To(sid)`；持有消息句柄时调用 `tg.SetMessageReactionRef`（自动按句柄选择目标会话与消息 ID）；需要保留原始 JSON 与部分结果时调用 `*Def.CallRaw`：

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

同类消息句柄入口还有 `tg.PinChatMessageRef` 与 `tg.UnpinChatMessageRef`。

查看运行中账号的全部操作与输入 Schema，见[查询账号能力](index.md#查询账号能力)；联调流程见[在平台上联调插件](development.md)。
