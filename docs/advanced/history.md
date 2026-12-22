---
title: 消息历史归档
description: 使用 sdk/history 查询共享消息归档、单条记录、平台补拉与管理员清除。
---

`sdk/history` 读取 Core 维护的共享消息归档（按 [Profile](../usage/profiles.md) 显式开启），或主动向适配器发起平台补拉。插件私有的多轮对话存储请使用 [`sdk/conversation`](llm.md#保存对话历史)。

| 函数 | 用途 |
| --- | --- |
| `history.Query(ctx, req)` | 按时间和局部键升序分页查询本地归档（自动排除已撤回记录） |
| `history.Get(ctx, session, msgID)` | 按平台消息 ID 读取单条记录或撤回墓碑 |
| `history.SupportsPull(ctx, session)` | 检查当前实例与会话类型是否支持平台补拉 |
| `history.Pull(ctx, req)` | 向[适配器补拉一页平台历史](../develop/adapter-messaging.md#平台历史补拉) |
| `history.ClearCurrent(ctx)` | 立即清除当前会话的归档正文（仅机器人管理员） |

## 筛选查询与游标分页

`history.QueryRequest` 支持按 `SenderID`、`Keyword`、`SegmentType` 与半开区间 `[Since, Until)` 筛选。当 `page.Next != nil` 时，保持原筛选条件并令 `q.After = page.Next` 继续翻页；检查 `page.Coverage.Gap` 可发现自启动或上次清除以来的归档写入失败：

```go title="query.go"
package plugin

import (
	"fmt"
	"log/slog"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/history"
)

func searchRecentText(c *sdk.CommandContext, keyword string) error {
	q := history.QueryRequest{
		Session:     c.Session(),
		SenderID:    c.User(),
		Keyword:     keyword,
		SegmentType: "text",
		Since:       time.Now().Add(-24 * time.Hour),
		Until:       time.Now(),
		Limit:       50,
	}

	total := 0
	for {
		page, err := history.Query(c, q)
		if errcode.Of(err) == errcode.FailedPrecondition {
			return c.Reply("Message archiving is disabled for this chat.")
		}
		if err != nil {
			return err
		}
		if page.Coverage.Gap.Count > 0 {
			slog.Warn("archive has write gaps",
				"count", page.Coverage.Gap.Count,
				"first", page.Coverage.Gap.First,
				"last", page.Coverage.Gap.Last,
			)
		}
		total += len(page.Records)
		if page.Next == nil {
			break
		}
		q.After = page.Next
	}
	return c.Reply(fmt.Sprintf("Found %d matching messages.", total))
}
```

## 单条查询与撤回墓碑

`history.Get` 返回指定平台消息 ID 的记录；已撤回消息的 `rec.Deleted` 为 `true` 且 `rec.Chain` 为空，未找到时返回 `errcode.NotFound`：

```go title="get.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/history"
)

func inspectMessage(c *sdk.CommandContext, msgID string) error {
	rec, err := history.Get(c, c.Session(), msgID)
	if errcode.Of(err) == errcode.NotFound {
		return c.Reply("Record not found.")
	}
	if err != nil {
		return err
	}
	if rec.Deleted {
		return c.Reply("That message was recalled.")
	}
	return c.Reply(rec.Chain.Text())
}
```

## 平台补拉

先调用 `history.SupportsPull` 判断能力，再用 `history.Pull` 按平台分页令牌 `page.NextToken` 续拉。本地归档关闭时也可补拉，开启时结果会自动写入归档。平台不支持时返回 `errcode.Unsupported`；调用出错时仍可能带回部分页面：

```go title="pull.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/history"
)

func pullPlatformHistory(c *sdk.CommandContext) error {
	ok, err := history.SupportsPull(c, c.Session())
	if err != nil {
		return err
	}
	if !ok {
		return c.Reply("Platform history pull is not supported in this chat.")
	}

	req := history.PullRequest{Session: c.Session(), Limit: 20}
	pulled := 0
	complete := false
	for i := 0; i < 3; i++ {
		page, err := history.Pull(c, req)
		if page != nil {
			pulled += len(page.Records)
			complete = page.Coverage.Complete
		}
		if errcode.Of(err) == errcode.Unsupported {
			return c.Reply("Platform history pull is unsupported.")
		}
		if err != nil {
			if pulled == 0 {
				return err
			}
			break
		}
		if page.NextToken == "" {
			break
		}
		req.Token = page.NextToken
	}
	return c.Reply(fmt.Sprintf("Pulled %d messages (complete=%v).", pulled, complete))
}
```

## 清除当前会话归档

`history.ClearCurrent(c)` 立即清除当前活跃会话的归档正文。Core 校验触发消息的原始 Actor，非机器人管理员返回 `errcode.PermissionDenied`；AI 工具调用只读当前会话，无权清除：

```go title="clear.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/history"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func registerClearCommand(p *sdk.Plugin) {
	p.Command("history", "clear").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
		if err := history.ClearCurrent(c); err != nil {
			return err
		}
		return c.Reply("Archived messages cleared.")
	})
}
```
