---
title: Message History Archive
description: Query shared Core message archives, look up individual records, pull platform history, and clear archives with sdk/history.
---

`sdk/history` reads Core's shared **Message Archive** (enabled per [Profile](../usage/profiles.md)) and requests explicit **Platform Pull** pages from adapters. For plugin-private multi-turn storage, use [`sdk/conversation`](llm.md#store-conversation-history).

| Function | Purpose |
| --- | --- |
| `history.Query(ctx, req)` | Page through local archive records in ascending time and key order (recalled messages excluded) |
| `history.Get(ctx, session, msgID)` | Read a single archived record or its recall tombstone by platform message ID |
| `history.SupportsPull(ctx, session)` | Check whether the adapter instance and chat type support platform pulls |
| `history.Pull(ctx, req)` | Request [one platform page](../develop/adapter-messaging.md#history-reader) from the adapter |
| `history.ClearCurrent(ctx)` | Immediately clear archived content for the current chat (bot admins only) |

## Filtered queries and cursor pagination

`history.QueryRequest` filters by `SenderID`, `Keyword`, `SegmentType`, and the half-open interval `[Since, Until)`. When `page.Next != nil`, keep filters unchanged and assign `q.After = page.Next` to fetch the next page. Inspect `page.Coverage.Gap` for archive write failures since startup or the last clear:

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

## Single-record lookup and tombstones

`history.Get` looks up one record by platform message ID. Recalled messages have `rec.Deleted == true` and an empty `rec.Chain`; missing records return `errcode.NotFound`:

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

## Platform pull

Check support with `history.SupportsPull`, then page with `history.Pull` by passing `page.NextToken` into `req.Token`. Pulls work even when local archiving is disabled (and store results when enabled). Unsupported chats return `errcode.Unsupported`; inspect `page` alongside `err` for partial results:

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

## Clear current chat archive

`history.ClearCurrent(c)` immediately deletes archived content for the active chat. Core verifies that the originating actor is a bot administrator (returning `errcode.PermissionDenied` otherwise). AI tool calls can read the current session only and cannot clear it:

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
