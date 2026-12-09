---
title: Media, editing, and streaming
description: Send and receive files, edit and delete messages, and stream text.
---

## Send images and files

Use a URL when one is available:

```go
return c.Reply("Here it is", message.ImageURL("https://example.com/chart.png"))
```

For in-memory content, such as a generated chart, use `sdk/media`:

```go
import "github.com/AlonaBot/AlonaBot/sdk/media"

func export(c *sdk.CommandContext) error {
	file, err := media.File(c, []byte("buy milk\ncall mom\n"), "todos.txt", "text/plain")
	if err != nil {
		return err
	}
	return c.Reply("Your list", file)
}
```

| Method | Content |
| --- | --- |
| `media.Image(c, data)` | Image |
| `media.Video(c, data)` | Video |
| `media.File(c, data, filename, contentType)` | File |

Use `media.Upload` to stream large files instead of loading them entirely into memory:

```go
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
```

## Receive images

An image parameter requires the user to attach an image after the command:

```go
	p.Command("size").Handle(func(c *sdk.CommandContext, img *message.ImageSegment) error {
		r, err := media.Open(c, img.Source)
		if err != nil {
			return err
		}
		defer r.Close()

		data, err := io.ReadAll(r)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("%d bytes", len(data)))
	})
```

`media.Open` returns an `io.ReadCloser`. Content downloads from the platform as it is read. Close it after use.

To handle images in arbitrary messages, iterate over the chain:

```go
p.OnMessage().Handle(func(c *sdk.MessageContext) error {
    images, err := c.GetSegments[message.ImageSegment]()
    if err != nil {
        return err
    }
    c.Logger().Info("images received", "count", len(images))
    return nil
})
```

## Edit and delete

Use the message identifier returned by `c.Send` to edit or delete:

```go
func work(c *sdk.CommandContext) error {
	sent, err := c.Send(message.Text("Working..."))
	if err != nil {
		return err
	}

	// ... Perform time-consuming work ...

	_, err = c.Edit(sent.Ref(), message.Text("Done."))
	return err
}
```

Delete the message using the reference from the send receipt:

```go
_, err := c.Delete(sent.Ref())
return err
```

`sent.Ref()` is a string you can store for later. The incoming message reference is `c.Event().Ref()`; use it for quoted replies:

```go
return c.Reply("Got it", message.Quote(c.Event().Ref()))
```

Editing and deletion require platform support; unsupported operations return `UNSUPPORTED`.

## Streaming

Use `c.Stream` for progressively generated content, such as model responses:

```go
func story(c *sdk.CommandContext) error {
	parts := []string{"Once upon a time, ", "there was a bot. ", "The end."}
	i := 0
	_, err := c.Stream(func(ctx context.Context) (string, error) {
		if i == len(parts) {
			return "", io.EOF
		}
		part := parts[i]
		i++
		return part, nil
	})
	return err
}
```

Supply a function that returns the next text chunk on each call and `io.EOF` when complete.

- With editing support, the SDK sends the first chunk and appends subsequent chunks by editing the same message.
- Without editing support, it collects the content and sends it once complete.

The plugin code is the same in both cases.

## Send to another session

`c.SendTo` takes the destination SID. Its first field is the bot account's instance name. For example, use `main` to send to a group:

```go
sid := message.SID("main", message.ChatGroup, "-100123456", "")
_, err := c.SendTo(sid, message.Text("Hello"))
return err
```

Save and reuse `c.Session()` when sending to an existing session. The owner can restrict which accounts may send proactively. Replies use the incoming account.

## Share with another plugin

Only the plugin that uploaded a media object can read it. To hand it to another plugin, issue a new token with `media.Grant(c, token, otherPluginID, sessions...)`; the new token can only be equal or narrower, never wider in sessions or lifetime.

For example, allow `alonabot-plugin-preview` to read and send the file in the current session, then pass the new token through your RPC. Omit the session to grant read access only.

```go
func grantPreview(c *sdk.CommandContext, token string) (string, error) {
    return media.Grant(c, token, "alonabot-plugin-preview", c.Session())
}
```

## Read forwarded messages

Expand forwarded messages in the current event with `c.GetSegments[message.ForwardSegment]()`. The `Items` in each segment preserve the available author, time, and message chain and can contain nested forwards. A partial read returns the available content and an error together:

```go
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

Read quoted content with `c.GetSegments[message.ReferenceSegment]()`. When supplied by the platform, `Snapshot.Chain` holds text and media, and `Snapshot.Source` and `Snapshot.OccurredAt` hold the author and time. Use `media.Open` for the media bytes. Sending a quote only needs the message reference.

## Send Markdown

```go
func title(c *sdk.CommandContext, plain bool) error {
    md := message.Markdown("**Title**\n[Link](https://example.com)")
    if plain {
        mdText := md.PlainText()
        _, err := c.Send(mdText)
        return err
    }
    _, err := c.Send(md)
    return err
}
```

The syntax is CommonMark with strikethrough. When the platform does not support Markdown, or the content contains images or HTML, `c.Send(md)` returns `UNSUPPORTED`; send `md.PlainText()` instead.

## Query formats for a session

`c.GetMessageFormats(sid)` returns the destination's `Formats`, `Extensions`, and `Combinations`. In background code use `send.GetMessageFormats(ctx, sid)`. Check both the receipt and error when sending, since a partial delivery returns both.

Send receipts record segment indexes. Pass `send.Options{KeepSegmentIndexes: true}` to require a mapping to the original segments. If a BeforeSend hook changes the normalized chain, Core returns `FAILED_PRECONDITION` before delivery.
