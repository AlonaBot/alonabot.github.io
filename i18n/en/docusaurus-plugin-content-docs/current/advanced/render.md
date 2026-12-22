---
title: HTML Rendering
description: Render HTML, Markdown, or Go templates into images through the Core-managed rendering service with sdk/render.
---

`sdk/render` fetches rendering settings from Core over the active Wire Session (see [Render service](../usage/settings.md#render-service) for setup) and sends HTTP requests directly to the rendering service with a pooled client, keeping large image bytes off the Wire Session.

## Render templates, HTML, and Markdown

`render.Image(ctx, req)` returns `render.Result` (`ImageBytes`, `MediaType`, `Width`, `Height`, `Engine`, `Duration`).

- Specify **exactly one** of `HTML`, `Markdown`, or `Template`; only `Template` accepts `Data` (use `html/template` for untrusted user input).
- Specify **at most one** of `Assets` (`fs.FS`) or `BaseURL`; put local CSS/images in `Assets` and reference them with relative URLs (modern Chromium blocks loopback and LAN URLs).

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
	// Pass HTML: "<h1>Export complete</h1>" to render raw HTML directly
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

## Engines and output options

Select `render.Blitz` (static HTML/CSS) or `render.Chromium` (full browser and restricted mode) via `Engine`, or leave it empty for the service default.

| `render.Options` field | Default | Purpose |
| --- | --- | --- |
| `ViewportWidth`, `ViewportHeight` | `800` × `720` | Viewport size in CSS pixels |
| `DeviceScaleFactor` | `1` | Pixel scale multiplier |
| `ViewportOnly` | `false` | `true` captures only the viewport; `false` captures the full page |
| `Selector` / `Clip` | empty / `nil` | Capture by CSS selector or `*render.Rect` (mutually exclusive) |
| `Format` / `JPEGQuality` / `Transparent` | `render.PNG` / `90` / `false` | Output encoding (`PNG`/`JPEG`), JPEG quality (`1`–`100`), transparent background |
| `ResourceTimeout` | `10s` | External resource load timeout (whole milliseconds) |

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

## Availability checks and restricted rendering

Before rendering model-generated or untrusted HTML, check `render.Available(c)` (`render.Ready`, `Disabled`, `Unconfigured`, or `RestrictedUnsupported`) and set `Restricted: true`. Restricted mode disables scripts and external requests; it requires `Engine: render.Chromium` and forbids `Assets` and `BaseURL`:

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

## Error handling and context requirements

`render.Image` and `render.Available` require an active handler or `OnActivated` context. Inactive sessions, disabled/unconfigured service, or HTTP 401 return `errcode.FailedPrecondition`; invalid fields or HTTP 400 return `errcode.InvalidArgument`; unreachable endpoints return `errcode.Unavailable`; other non-2xx statuses return `errcode.Internal`. Use `errors.As` for `*render.HTTPError` to inspect status code and response body:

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

For uploading and sending media files, see [Media and Forwards](media.md).
