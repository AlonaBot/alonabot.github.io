---
title: 媒体、转发与引用
description: 发送和接收图片视频文件，授权其他插件读取，展开合并转发与引用快照。
---

编辑、撤回、流式输出、跨会话发送、Markdown 与消息格式查询见[消息进阶](messaging.md)。

## 发送图片和文件

已有 HTTPS 网址时直接发送：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func sendChartURL(c *sdk.CommandContext) error {
	return c.Reply("Here it is", message.ImageURL("https://example.com/chart.png"))
}
```

内容已在内存中（如动态生成的图表或导出文件）时，使用 `sdk/media`。不超过 1 MiB 的字节会内联发送，更大的数据会自动先上传到 Core：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
)

func sendChart(c *sdk.CommandContext, pngBytes []byte) error {
	img, err := media.Image(c, pngBytes)
	if err != nil {
		return err
	}
	return c.Reply("Daily chart", img)
}

func exportTodos(c *sdk.CommandContext) error {
	file, err := media.File(c, []byte("buy milk\ncall mom\n"), "todos.txt", "text/plain")
	if err != nil {
		return err
	}
	return c.Reply("Your list", file)
}
```

| 方法 | 内容 |
| --- | --- |
| `media.Image(c, data)` | 图片 |
| `media.Video(c, data)` | 视频 |
| `media.File(c, data, 文件名, MIME)` | 文件 |

大文件不要整个读进内存，用 `media.Upload` 从 `io.Reader` 分块上传（传入空 MIME 时自动探测）：

```go
package plugin

import (
	"os"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func sendBackup(c *sdk.CommandContext, path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()

	ref, err := media.Upload(c, f, "application/zip")
	if err != nil {
		return err
	}
	return c.Reply("Backup", message.File(ref.Source(), "backup.zip"))
}
```

需要将 HTML、Markdown 或 Go 模板渲染为图片再发送时，见[HTML 渲染](render.md)。

## 接收图片 {#接收图片}

把命令 Handler 的参数写成 `*message.ImageSegment`，用户就要在命令后附带一张图片。`media.Open` 返回 `io.ReadCloser`，按需从平台拉取字节，用完必须关闭：

```go
package plugin

import (
	"fmt"
	"io"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerImageSize(p *sdk.Plugin) {
	p.Command("size").Handle(func(c *sdk.CommandContext, img *message.ImageSegment) error {
		r, err := media.Open(c, img.Source)
		if err != nil {
			return err
		}
		defer r.Close()

		n, err := io.Copy(io.Discard, r)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("%d bytes", n))
	})
}
```

处理任意消息中的图片时，用 `c.GetSegments[message.ImageSegment]()` 筛选图片片段，再把片段的 `Source` 传给 `media.Open`：

```go
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerImageWatcher(p *sdk.Plugin) {
	p.OnMessage().Handle(func(c *sdk.MessageContext) error {
		images, err := c.GetSegments[message.ImageSegment]()
		if err != nil {
			return err
		}
		slog.Info("images received", "count", len(images))
		return nil
	})
}
```

## 交给其他插件读取

媒体令牌只能由上传或接收它的插件读取。使用 `media.Grant(c, token, 对方插件 ID, 会话...)` 签发受限的新令牌，权限与有效期不能超过原令牌；省略会话时只授予读取权限，传入会话 SID 时同时允许向这些会话发送：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
)

func grantPreview(c *sdk.CommandContext, token string) (string, error) {
	return media.Grant(c, token, "alonabot-plugin-preview", c.Session())
}
```

签发后通过插件间 RPC 将新令牌传递给目标插件。上传授权令牌和 Adapter 读租约不能再次转授。

## 读取合并转发与引用

### 合并转发

用 `c.GetSegments[message.ForwardSegment]()` 展开当前消息中的合并转发。每条 `item` 包含作者、时间与消息链（支持嵌套转发）；部分读取失败时会同时返回已读内容和错误：

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func forwardedText(c *sdk.MessageContext) ([]string, error) {
	forwards, err := c.GetSegments[message.ForwardSegment]()
	var lines []string
	for _, forward := range forwards {
		for _, item := range forward.Items {
			lines = append(lines, item.Chain.Text())
		}
	}
	return lines, err
}
```

### 引用消息快照

用 `c.GetSegments[message.ReferenceSegment]()` 读取被引用消息的内容。平台提供引用快照时，`Snapshot.Chain` 保存正文与媒体，`Snapshot.Source` 与 `Snapshot.OccurredAt` 保存作者与时间；其中的媒体同样通过 `media.Open` 读取：

```go
package plugin

import (
	"fmt"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func inspectQuote(c *sdk.CommandContext) error {
	refs, err := c.GetSegments[message.ReferenceSegment]()
	if err != nil {
		return err
	}
	var lines []string
	for _, ref := range refs {
		if ref.Snapshot == nil {
			continue
		}
		author := "unknown"
		if ref.Snapshot.Source != nil && ref.Snapshot.Source.DisplayName != "" {
			author = ref.Snapshot.Source.DisplayName
		}
		when := "unknown time"
		if !ref.Snapshot.OccurredAt.IsZero() {
			when = ref.Snapshot.OccurredAt.Format(time.RFC3339)
		}
		lines = append(lines, fmt.Sprintf("[%s] %s: %s", when, author, ref.Snapshot.Chain.Text()))
	}
	if len(lines) == 0 {
		return c.Reply("No quoted content found.")
	}
	return c.Reply(strings.Join(lines, "\n"))
}
```

发送引用消息只需传入消息句柄 `message.Quote(ref)`，不需要填充 `Snapshot`。
