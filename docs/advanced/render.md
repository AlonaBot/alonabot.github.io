---
title: HTML 渲染
description: 通过 sdk/render 调用 Core 托管的渲染服务，将 HTML、Markdown 或 Go 模板渲染为图片。
---

`sdk/render` 通过当前活跃的 Wire Session 从 Core 读取渲染服务配置（启用与配置方法见[渲染服务](../usage/settings.md#渲染服务)），随后复用 HTTP 连接池直连渲染服务，大体积图片字节不经 Wire Session 中转。

## 渲染模板、HTML 与 Markdown

`render.Image(ctx, req)` 返回 `render.Result`（含 `ImageBytes`、`MediaType`、`Width`、`Height`、`Engine`、`Duration`）。

- `HTML`、`Markdown`、`Template` 须且仅指定其一；仅 `Template` 接受 `Data`（用户输入应使用 `html/template` 转义）。
- `Assets`（`fs.FS`）与 `BaseURL` 最多指定其一；本地 CSS/图片请放入 `Assets` 并用相对路径引用（现代 Chromium 会拦截页面访问回环与局域网地址）。

```go title="render.go"
package plugin

import (
	"embed"
	"html/template"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/render"
)

//go:embed assets/card.css assets/logo.png
var cardAssets embed.FS

//go:embed assets/card.html
var cardHTML string

var cardTemplate = template.Must(template.New("card").Parse(cardHTML))

func renderCard(c *sdk.CommandContext, text string) (message.Content, error) {
	img, err := render.Image(c, render.Request{
		Template: cardTemplate,
		Data:     text,
		Assets:   cardAssets,
	})
	if errcode.Of(err) == errcode.FailedPrecondition {
		return message.Text("Rendering service is not enabled or configured."), nil
	}
	if err != nil {
		return nil, err
	}
	return media.Image(c, img.ImageBytes)
}

func renderHTMLAndMarkdown(c *sdk.CommandContext, report string) (message.Content, error) {
	// 渲染纯 HTML 片段可用 HTML: "<h1>Export complete</h1>"
	img, err := render.Image(c, render.Request{
		Markdown: report,
		Engine:   render.Blitz,
		Options: render.Options{
			Format:      render.JPEG,
			JPEGQuality: 85,
		},
	})
	if err != nil {
		return nil, err
	}
	return media.Image(c, img.ImageBytes)
}
```

## 引擎与输出选项

`Engine` 可选 `render.Blitz`（静态 HTML/CSS）或 `render.Chromium`（完整浏览器与受限模式），留空采用服务缺省引擎。

| `render.Options` 字段 | 缺省值 | 说明 |
| --- | --- | --- |
| `ViewportWidth`、`ViewportHeight` | `800` × `720` | 视口尺寸（CSS 像素） |
| `DeviceScaleFactor` | `1` | 缩放倍数 |
| `ViewportOnly` | `false` | `true` 仅截取固定视口，`false` 截取整页 |
| `Selector` / `Clip` | 空 / `nil` | 按 CSS 选择器或 `*render.Rect` 裁剪，二者互斥 |
| `Format` / `JPEGQuality` / `Transparent` | `render.PNG` / `90` / `false` | 输出编码（`PNG`/`JPEG`）、JPEG 质量（1～100）与透明背景 |
| `ResourceTimeout` | `10s` | 外部资源加载超时（整毫秒） |

```go title="options.go"
package plugin

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/render"
)

func renderCardRegion(c *sdk.CommandContext, html string) (message.Content, error) {
	img, err := render.Image(c, render.Request{
		HTML:   html,
		Engine: render.Chromium,
		Options: render.Options{
			ViewportWidth:     640,
			ViewportHeight:    480,
			DeviceScaleFactor: 2,
			Selector:          "#summary-card",
			Format:            render.JPEG,
			JPEGQuality:       88,
			ResourceTimeout:   5 * time.Second,
		},
	})
	if err != nil {
		return nil, err
	}
	return media.Image(c, img.ImageBytes)
}
```

## 可用性检查与受限渲染

渲染模型生成或外部不可信内容前，先调用 `render.Available(c)` 检查能力（返回 `render.Ready`、`Disabled`、`Unconfigured` 或 `RestrictedUnsupported`），并在请求中设置 `Restricted: true`。受限模式会禁用脚本与外部资源加载，必须显式设置 `Engine: render.Chromium` 且禁止携带 `Assets` 或 `BaseURL`：

```go title="restricted.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/render"
)

func renderUntrustedHTML(c *sdk.CommandContext, modelHTML string) (message.Content, error) {
	status, err := render.Available(c)
	if err != nil {
		return nil, err
	}
	if status != render.Ready {
		return message.Text("Restricted rendering is unavailable."), nil
	}
	img, err := render.Image(c, render.Request{
		HTML:       modelHTML,
		Engine:     render.Chromium,
		Restricted: true,
	})
	if err != nil {
		return nil, err
	}
	return media.Image(c, img.ImageBytes)
}
```

## 错误处理与上下文要求

`render.Image` 与 `render.Available` 需传入活跃 Handler 或 `OnActivated` 上下文（未激活会话、禁用、未配端点或 HTTP 401 返回 `errcode.FailedPrecondition`；非法字段组合或 HTTP 400 返回 `errcode.InvalidArgument`；网络不可达返回 `errcode.Unavailable`；其余非 2xx 返回 `errcode.Internal`）。用 `errors.As` 提取 `*render.HTTPError` 可查看原始状态码与响应体：

```go title="errors.go"
package plugin

import (
	"errors"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/media"
	"github.com/AlonaBot/AlonaBot/sdk/render"
)

func renderWithErrorHandling(c *sdk.CommandContext, markdown string) error {
	img, err := render.Image(c, render.Request{Markdown: markdown})
	if err != nil {
		var httpErr *render.HTTPError
		if errors.As(err, &httpErr) {
			slog.Warn("render HTTP error", "status", httpErr.StatusCode, "body", httpErr.Body)
		}
		if errcode.Of(err) == errcode.FailedPrecondition {
			return c.Reply("Check render settings in Core or WebUI.")
		}
		return err
	}
	seg, err := media.Image(c, img.ImageBytes)
	if err != nil {
		return err
	}
	return c.Reply("", seg)
}
```

图片上传与媒体收发见[媒体收发与转发](media.md)。
