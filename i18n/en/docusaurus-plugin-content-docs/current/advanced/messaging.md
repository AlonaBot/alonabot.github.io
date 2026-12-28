---
title: Advanced messaging
description: Edit and delete messages, stream long output, send across sessions, format Markdown, query target formats, and inspect partial receipts.
---

This page covers editing, deleting, streaming output, cross-session delivery, Markdown, target format discovery, and partial-success receipts. For images, files, forwards, and quoted snapshots, see [Media, forwards, and quotes](media.md).

## Edit and delete {#edit-and-delete}

`c.Send` returns a `*message.SendResult` whose `sent.Ref()` handle can be edited, deleted, or persisted for later background calls with `send.Edit` and `send.Delete`:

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

Use `c.Event().Ref()` to quote the incoming message:

```go
return c.Reply("Got it", message.Quote(c.Event().Ref()))
```

Editing and deleting require platform support and return `errcode.Unsupported` when unavailable. `c.Delete(ref1, ref2)` accepts 1 to 100 handles belonging to the same full conversation SID (including any topic).

## Streaming {#streaming}

When text arrives incrementally (such as LLM output), stream it to the active conversation with `c.Stream`. Each callback returns the next chunk and finishes with `io.EOF` (which may be returned together with the final chunk):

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

- **Automatic splitting**: Splits along character boundaries according to the target's declared `TextLimit`, flushing each message before starting the next.
- **Edit vs. buffer**: When the inbound event declares edit support, the first chunk is sent using reply settings and subsequent chunks edit that message with throttling. Otherwise, text is buffered locally and split on `io.EOF`.
- **Partial results**: On cancellation or send failure, `c.Stream` still returns every `message.StreamMessage` produced so far alongside the error. Unsent splits populate only `Text`, leaving `Ref` and `Accepted` empty.

`message.StreamMessage` fields:

| Field | Meaning |
| --- | --- |
| `Text` | Full text generated for this platform message |
| `Ref` | Reference from the first send; empty if the initial send failed or was never attempted |
| `Accepted` | Prefix of `Text` last confirmed with `message.SendAccepted` |
| `Unknown` | `true` when the latest send or edit returned `message.SendUnknown` (preserving prior `Accepted`) |
| `Results` | All `[]*message.SendResult` receipts for this message in request order |

## Send to another session

Use `c.SendTo` inside handlers with a conversation SID whose first segment is the Adapter instance ID. Outside handlers (such as HTTP callbacks or background goroutines), use `sdk/send`:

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

Store and reuse `c.Session()` to message an existing conversation later. Administrators can restrict which instances a plugin may use for proactive sends; replies to an incoming message always use the inbound instance.

## Send Markdown

`message.Markdown` accepts CommonMark plus strikethrough. When the target instance supports `message.markdown`, Core renders it to platform rich text and returns `errcode.Unsupported` if the content contains images or raw HTML. When the target instance does not support `message.markdown`, Core automatically degrades it to plain text. Call `md.PlainText()` when you need explicit plain-text conversion in component code:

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
	// Markdown containing images or raw HTML still returns errcode.Unsupported on Markdown-capable targets.
	if errcode.Of(err) == errcode.Unsupported {
		_, err = c.Send(md.PlainText(), send.Options{ReplyConfig: true})
	}
	return err
}
```

## Target formats and partial receipts

### Query target formats

Before composing platform-sensitive messages, call `c.MessageFormats(sid)` inside a handler or `send.MessageFormats(ctx, sid)` from background code. The returned `*message.OutboundDescription` reports `Formats`, `Extensions`, and `Combinations`:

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

An Adapter may return a partial description alongside an error; check `desc != nil` before discarding it.

### Keep segment indexes and inspect partial receipts

When a multipart send succeeds only partially, Core returns **both a non-nil receipt and an error**. Pass `send.Options{KeepSegmentIndexes: true}` when `PartResults[i].SegmentIndexes` must map strictly to your original chain indexes; if any `BeforeSend` hook modifies the normalized chain, Core fails before delivery with `errcode.FailedPrecondition`:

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
