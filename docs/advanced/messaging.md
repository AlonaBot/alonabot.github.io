---
title: 消息进阶
description: 编辑与撤回消息、流式输出、跨会话发送、Markdown、格式查询与部分成功回执。
---

本页涵盖消息编辑与撤回、流式输出、跨会话发送、Markdown 以及目标会话格式与回执处理。图片、文件、合并转发与引用快照见[媒体、转发与引用](media.md)。

## 编辑和撤回 {#编辑和撤回}

`c.Send` 返回的 `*message.SendResult` 包含消息句柄 `sent.Ref()`，可用于后续编辑或撤回，也可持久化后在后台用 `send.Edit` / `send.Delete` 调用：

```go
package plugin

import (
	"fmt"
	"os"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func exportReport(c *sdk.CommandContext, reportPath string) error {
	sent, err := c.Send(message.Text("Working..."))
	if err != nil {
		return err
	}

	data, err := os.ReadFile(reportPath)
	if err != nil {
		_, _ = c.Delete(sent.Ref())
		return err
	}

	_, err = c.Edit(sent.Ref(), message.Text(fmt.Sprintf("Done (%d bytes).", len(data))))
	return err
}
```

入站消息的句柄由 `c.Event().Ref()` 获取，可用于引用回复：

```go
return c.Reply("Got it", message.Quote(c.Event().Ref()))
```

编辑和撤回依赖平台能力，不支持时返回 `errcode.Unsupported`。批量撤回时 `c.Delete(ref1, ref2)` 接受同一完整会话 SID（含话题）下的 1～100 个句柄。

## 流式输出 {#流式输出}

内容逐步产生时（如大模型响应），用 `c.Stream` 向当前会话流式输出。每次回调返回下一段文本增量，结束时返回 `io.EOF`（可与末段文本同时返回）：

```go
package plugin

import (
	"context"
	"io"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func story(c *sdk.CommandContext) error {
	parts := []string{"Once upon a time, ", "there was a bot. ", "The end."}
	i := 0
	msgs, err := c.Stream(func(ctx context.Context) (string, error) {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		if i == len(parts) {
			return "", io.EOF
		}
		part := parts[i]
		i++
		return part, nil
	})
	for _, m := range msgs {
		if m.Unknown || m.Accepted != m.Text {
			slog.Warn("stream message incomplete",
				"ref", m.Ref,
				"accepted_len", len(m.Accepted),
				"total_len", len(m.Text),
				"unknown", m.Unknown,
			)
		}
	}
	return err
}
```

- **自动分段**：按目标平台声明的单条消息长度限制（`TextLimit`）在字符边界拆分为多条消息，前一条刷写完成后再发送下一条。
- **编辑与缓冲**：入站事件声明支持编辑时，首段按回复设置发出，后续增量受节流控制编辑同一条消息；不支持编辑或无入站事件时，先本地缓冲并在 `io.EOF` 后分段发出。
- **部分结果**：中途取消或失败时仍返回截至失败前的 `[]message.StreamMessage` 与错误；未发出的分段仅填充 `Text`，其 `Ref` 与 `Accepted` 为空。

`message.StreamMessage` 字段：

| 字段 | 说明 |
| --- | --- |
| `Text` | 该条平台消息生成的全部文本 |
| `Ref` | 首次发送成功得到的消息句柄；首送失败或未发送时为空 |
| `Accepted` | 平台最近一次明确确认（`message.SendAccepted`）的 `Text` 前缀 |
| `Unknown` | 最近一次发送或编辑返回 `message.SendUnknown` 时为 `true`（保留先前 `Accepted`） |
| `Results` | 该条消息历次发送与编辑的 `[]*message.SendResult` 回执（按请求顺序） |

## 发到别的会话

在 Handler 中用 `c.SendTo` 按聊天会话 SID 发送，第一段为机器人账号实例名；在 HTTP 回调或后台协程等无 Handler 上下文的场景中使用 `sdk/send`：

```go
package plugin

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func notifyGroup(c *sdk.CommandContext) error {
	sid := message.SID("main", message.ChatGroup, "-100123456", "")
	_, err := c.SendTo(sid, message.Text("Deployment finished."))
	return err
}

func notifyInBackground(ctx context.Context, sid string) error {
	return send.Text(ctx, sid, "Background sync complete.")
}
```

发送到已有会话时可保存并复用 `c.Session()`。机器人管理员可在配置中限制插件允许主动发送的账号实例；回复当前消息始终沿用入站账号。

## 发送 Markdown

`message.Markdown` 支持 CommonMark 与删除线。目标实例支持 `message.markdown` 时，Core 将其渲染为平台富文本（内容含图片或原始 HTML 时返回 `errcode.Unsupported`）；目标实例不支持 `message.markdown` 时，Core 自动将其降级为普通纯文本发送。如需在组件侧显式取得纯文本，仍可调用 `md.PlainText()`：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func sendSummary(c *sdk.CommandContext) error {
	md := message.Markdown("**Release v0.7.0**\nSee [changelog](https://example.com).")
	_, err := c.Send(md, send.Options{ReplyConfig: true})
	// 若内容包含图片或原始 HTML，在支持 Markdown 的平台仍可能返回 errcode.Unsupported。
	if errcode.Of(err) == errcode.Unsupported {
		_, err = c.Send(md.PlainText(), send.Options{ReplyConfig: true})
	}
	return err
}
```

## 查询目标会话的格式与部分成功回执

### 查询目标会话的格式

发送前需要确认目标会话支持哪些格式、平台扩展或组合约束时，Handler 中调用 `c.MessageFormats(sid)`，后台上下文调用 `send.MessageFormats(ctx, sid)`。返回的 `*message.OutboundDescription` 包含 `Formats`、`Extensions` 与 `Combinations`：

```go
package plugin

import (
	"context"
	"fmt"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func describeFormats(c *sdk.CommandContext) error {
	desc, err := c.MessageFormats(c.Session())
	if err != nil && desc == nil {
		return err
	}
	var supported []string
	for _, f := range desc.Formats {
		if f.Status == message.SupportSupported {
			supported = append(supported, f.Name)
		}
	}
	return c.Reply(fmt.Sprintf("Formats: %s (extensions=%d, rules=%d)",
		strings.Join(supported, ", "), len(desc.Extensions), len(desc.Combinations)))
}

func supportsMarkdown(ctx context.Context, sid string) (bool, error) {
	desc, err := send.MessageFormats(ctx, sid)
	if desc == nil {
		return false, err
	}
	for _, f := range desc.Formats {
		if f.Name == "markdown" {
			return f.Status == message.SupportSupported, err
		}
	}
	return false, err
}
```

Adapter 可能同时返回描述与错误，先检查 `desc != nil` 再决定是否降级。

### 保留片段下标与部分成功回执

多段消息在部分投递成功时，Core 会**同时返回非空回执和错误**。需要把 `PartResults[i].SegmentIndexes` 严格映射回调用方原始消息链下标时，传入 `send.Options{KeepSegmentIndexes: true}`；若任意 `BeforeSend` Hook 改写了规范化后的消息链，Core 会在投递前返回 `errcode.FailedPrecondition`：

```go
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func sendMultipart(c *sdk.CommandContext, imageURL string) error {
	chain := message.Chain{
		message.Text("Report ready"),
		message.ImageURL(imageURL),
	}
	receipt, err := c.Send(chain, send.Options{KeepSegmentIndexes: true})
	if receipt != nil {
		for _, part := range receipt.PartResults {
			if part.Status != message.PartAccepted {
				slog.Warn("segment delivery incomplete",
					"part", part.PartIndex,
					"segments", part.SegmentIndexes,
					"status", part.Status,
					"error", part.Error,
				)
			}
		}
	}
	return err
}
```
