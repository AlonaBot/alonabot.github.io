---
title: Media, forwards, and quotes
description: Send and receive images, videos, and files, grant media tokens to other plugins, and read forwards and quoted snapshots.
---

For editing, deleting, streaming output, cross-session sends, Markdown, and outbound format queries, see [Advanced messaging](messaging.md).

## Send images and files

If the file already has an HTTPS URL, send it directly:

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

When bytes are already in memory (such as a generated chart or exported file), use `sdk/media`. Payloads up to 1 MiB are sent inline; larger payloads are uploaded to Core automatically:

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

| Helper | Media type |
| --- | --- |
| `media.Image(c, data)` | Image |
| `media.Video(c, data)` | Video |
| `media.File(c, data, filename, mime)` | File |

For large files, avoid loading the entire file into memory. Stream from an `io.Reader` with `media.Upload` (an empty MIME type is sniffed automatically):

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

To render HTML, Markdown, or Go templates into images before sending, see [HTML rendering](render.md).

## Receive images {#receive-images}

Declare `*message.ImageSegment` on a command handler to require an attached image. `media.Open` returns an `io.ReadCloser` that downloads bytes on demand; always close it:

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

To inspect images in arbitrary messages, filter with `c.GetSegments[message.ImageSegment]()` and pass each segment's `Source` to `media.Open`:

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

## Share with another plugin

Media tokens are readable only by the plugin that uploaded or received them. Call `media.Grant(c, token, granteePluginID, sessions...)` to issue a narrowed token with the same expiry. Omitting sessions grants read-only access; passing session SIDs also allows sending to those sessions:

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

Pass the granted token to the target plugin over RPC. Upload grant tokens and Adapter read leases cannot be re-granted.

## Read forwards and quotes

### Forwarded messages

Use `c.GetSegments[message.ForwardSegment]()` to expand combined forwards in the current message. Each `item` holds its author, timestamp, and message chain (including nested forwards). Partial read failures return both the loaded items and an error:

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

### Quoted message snapshots

Use `c.GetSegments[message.ReferenceSegment]()` to read quoted messages. When the platform provides a snapshot, `Snapshot.Chain` holds the body and media, while `Snapshot.Source` and `Snapshot.OccurredAt` hold the author and timestamp; read nested media with `media.Open`:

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

When sending a quote, pass only the message reference via `message.Quote(ref)`; leave `Snapshot` unset.
