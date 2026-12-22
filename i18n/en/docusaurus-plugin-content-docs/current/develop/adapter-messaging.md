---
title: Outbound delivery, formats, and command menus
description: Implement chain sending, send plans, format policies, preflight checks, history pulls, and command menus.
---

Building on the single-segment `SendText` example in [Build an Adapter](./adapter.md), this page covers multi-segment delivery, format policies, platform history pulls, and command menus.

## Send messages: segment, chain, or plan

The SDK chooses exactly one send path in fixed priority order and never falls back on failure:

| Priority | Interface | When to use |
| --- | --- | --- |
| 1 | `adapter.SendPlanner` | One logical message needs multiple platform requests (albums, split media, deferred uploads) |
| 2 | `adapter.ChainSender` | Platform accepts an entire Message Chain in one request |
| 3 | Standalone senders (`TextSender`, `ImageSender`, etc.) | Independent per-segment sending |

### Whole-chain sending: ChainSender and NewReceipt

Implement `ChainSender` and record physical platform operations in order with `adapter.NewReceipt(to)`. Set `SegmentIndexes` to zero-based positions in the original chain. When the platform confirms acceptance without returning a message ID, mark acceptance (`adapter.Accepted()` or `MessageIDsUnavailable: true`) rather than unknown:

```go
package component

import (
	"context"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type chainInstance struct {
	post func(ctx context.Context, to, body string) (string, error)
}

func (i *chainInstance) SendChain(ctx context.Context, to string, chain message.Chain) (*message.SendResult, *errcode.Error) {
	var parts []string
	indexes := make([]uint32, 0, len(chain))
	for idx, seg := range chain {
		text, ok := seg.(message.TextSegment)
		if !ok {
			return adapter.Rejected(), errcode.Unsupported.New("only text segments are supported")
		}
		parts = append(parts, text.Text)
		indexes = append(indexes, uint32(idx))
	}

	msgID, err := i.post(ctx, to, strings.Join(parts, ""))
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.Errorf("send failed: %v", err)
	}

	receipt := adapter.NewReceipt(to)
	part := message.PartResult{
		Status:         message.PartAccepted,
		SegmentIndexes: indexes,
	}
	if msgID != "" {
		part.PlatformMessageIDs = []string{msgID}
	} else {
		part.MessageIDsUnavailable = true
	}
	receipt.Add(part)
	return receipt.Result(time.Now(), nil)
}
```

### Send plans and media reads: SendPlanner

Implement `SendPlanner` to group and validate segments before executing anything. Defer media reads and platform requests to each operation's `Execute` callback using that callback's `ctx`. If an operation fails or is cancelled, the SDK retains accepted receipts and marks remaining operations as not attempted:

```go
package component

import (
	"context"
	"io"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type mediaInstance struct {
	core        adapter.Core
	sendTextAPI func(ctx context.Context, to, text string) (string, error)
	uploadImage func(ctx context.Context, to string, r io.Reader) (string, error)
	sendURLAPI  func(ctx context.Context, to, url string) (string, error)
}

func (i *mediaInstance) SendPlan(_ context.Context, to string, chain message.Chain) ([]adapter.SendOperation, *errcode.Error) {
	ops := make([]adapter.SendOperation, 0, len(chain))
	for idx, seg := range chain {
		index := uint32(idx)
		switch s := seg.(type) {
		case message.TextSegment:
			text := s.Text
			ops = append(ops, adapter.SendOperation{
				SegmentIndexes: []uint32{index},
				Execute: func(ctx context.Context) (*message.SendResult, *errcode.Error) {
					id, err := i.sendTextAPI(ctx, to, text)
					if err != nil {
						return adapter.Rejected(), errcode.Unavailable.New(err.Error())
					}
					if id == "" {
						return adapter.Accepted(), nil // Platform confirmed acceptance without an ID.
					}
					return adapter.Accepted(id), nil
				},
			})
		case message.ImageSegment:
			src := s.Source
			ops = append(ops, adapter.SendOperation{
				SegmentIndexes: []uint32{index},
				Execute: func(ctx context.Context) (*message.SendResult, *errcode.Error) {
					return i.sendImage(ctx, to, src)
				},
			})
		default:
			return nil, errcode.Unsupported.Errorf("segment %d is not supported", idx)
		}
	}
	return ops, nil
}

func (i *mediaInstance) sendImage(ctx context.Context, to string, src message.MediaSource) (*message.SendResult, *errcode.Error) {
	if src.HTTPSURL != "" {
		id, err := i.sendURLAPI(ctx, to, src.HTTPSURL)
		if err != nil {
			return adapter.Rejected(), errcode.Unavailable.New(err.Error())
		}
		return adapter.Accepted(id), nil
	}
	if src.MediaRef == "" {
		return adapter.Rejected(), errcode.InvalidArgument.New("image requires https_url or media_ref")
	}

	// For platforms that fetch by URL, use MediaURL:
	// mediaURL, _, err := i.core.MediaURL(ctx, src.MediaRef, "")
	// For custom chunked reads, loop over i.core.ReadMedia(ctx, src.MediaRef, offset, 64<<10).
	body, err := adapter.OpenMedia(ctx, i.core, src.MediaRef)
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.New(err.Error())
	}
	defer body.Close()

	id, err := i.uploadImage(ctx, to, body)
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.New(err.Error())
	}
	return adapter.Accepted(id), nil
}
```

| Media helper | Purpose |
| --- | --- |
| `adapter.OpenMedia(ctx, core, token)` | Stream Core-authorized media as an `io.ReadCloser` for uploads |
| `core.ReadMedia(ctx, token, offset, length)` | Read 1 B–1 MiB chunks by offset for resumable or custom chunk uploads |
| `core.MediaURL(ctx, token, baseURL)` | Obtain a temporary read-only URL with expiry for URL-fetching platforms |

## Declare message formats

The registry infers standard formats from standalone sender interfaces. For `ChainSender` or `SendPlanner`, declare supported standard formats and policies with `Registry.Support`, composition rules with `Registry.WithCombinations`, and a read-only preflight handler with `Registry.WithCheck`.

Preflight inspects only the chain and Core-authorized metadata—never read media, contact the platform, or sign buttons. Return `message.SupportUnknown` when deciding metadata is missing, and enforce the same rules during sending:

```go
package component

import (
	"context"
	"unicode/utf8"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerFormats(r *adapter.Registry[*formatInstance]) {
	r.Support(message.StandardText.Key(), adapter.FormatPolicy{
		TextLimit: &message.TextLimit{Max: 4096, Unit: message.TextUnicodeCodePoints},
	}).Support(message.StandardImage.Key(), adapter.FormatPolicy{
		Sources:   []message.MediaSourceName{message.SourceHTTPSURL, message.SourceMediaRef},
		TextLimit: &message.TextLimit{Max: 1024, Unit: message.TextUnicodeCodePoints},
	}).WithCombinations(message.CombinationRule{
		Name:        "image_caption",
		Formats:     []string{"image", "text"},
		Description: "At most one image with an optional text caption.",
	}).WithCheck((*formatInstance).CheckMessage)
}

type formatInstance struct{ adapter.Instance }

func (*formatInstance) CheckMessage(_ context.Context, _ string, chain message.Chain) (message.SupportStatus, *errcode.Error) {
	images := 0
	for _, seg := range chain {
		switch s := seg.(type) {
		case message.TextSegment:
			if utf8.RuneCountInString(s.Text) > 4096 {
				return message.SupportUnsupported, errcode.InvalidArgument.New("text exceeds 4096 code points")
			}
		case message.ImageSegment:
			images++
			if images > 1 {
				return message.SupportUnsupported, errcode.InvalidArgument.New("rule image_caption allows at most one image")
			}
			// Return SupportUnknown when MIME metadata needed to decide is unavailable.
			if s.Source.MediaRef != "" && s.Source.MIME == "" {
				return message.SupportUnknown, nil
			}
		}
	}
	return message.SupportSupported, nil
}
```

### Inbound reference snapshots

Inbound quotes may populate `ReferenceSegment.Snapshot` with original content, sender, and timestamp for plugin consumers. The snapshot source must belong to the same target chat:

```go
package component

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func buildQuotedMessage(account *adapter.Context, chatID, msgID, replyToID, replyAuthorID, replyAuthorName, replyText string, replyAt time.Time) *message.Event {
	base := account.Chat(chatID, message.ChatGroup).Actor("alice", "Alice").At(time.Now()).Base()
	quote := message.Quote(message.Ref(base.Session, replyToID))
	quote.Snapshot = &message.ForwardItem{
		OccurredAt: replyAt,
		Source: &message.ForwardSource{
			ExternalUserID: replyAuthorID,
			DisplayName:    replyAuthorName,
		},
		Chain: message.Chain{message.Text(replyText)},
	}
	return adapter.MessageCreated(base, message.CreatedPayload{
		PlatformMessageID: msgID,
		Chain:             message.Chain{quote, message.Text("Agreed.")},
	})
}
```

## Platform history pull {#history-reader}

Instances that support [Platform Pulls](../advanced/history.md#platform-pull) implement `adapter.HistoryReader`. Return `false` from `SupportsHistory` for unsupported chat types. In `PullHistory`, fetch one page for `Session`, `[Since, Until)`, and `Limit`, return the platform continuation token in `NextToken` (and read it from `Token` on the next call), set `Coverage.Complete` only with explicit platform evidence, and return partial pages alongside errors:

```go
package component

import (
	"context"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/history"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

var _ adapter.HistoryReader = (*historyInstance)(nil)

type historyInstance struct {
	adapter.Instance
	fetchPage func(ctx context.Context, chatID string, since, until time.Time, limit uint32, token string) ([]history.Record, string, bool, error)
}

func (*historyInstance) SupportsHistory(chatType message.ChatType) bool {
	return chatType == message.ChatGroup || chatType == message.ChatPrivate
}

func (i *historyInstance) PullHistory(ctx context.Context, req history.PullRequest) (*history.Page, error) {
	target, err := adapter.ParseChatTarget(req.Session)
	if err != nil {
		return nil, err
	}
	records, nextToken, complete, fetchErr := i.fetchPage(ctx, target.ChatID, req.Since, req.Until, req.Limit, req.Token)
	page := &history.Page{
		Records:   records,
		NextToken: nextToken,
		Coverage: history.Coverage{
			Since:    req.Since,
			Until:    req.Until,
			Complete: complete && fetchErr == nil,
		},
	}
	// Preserve already-fetched records alongside any error.
	return page, fetchErr
}
```

## Platform command menus

Implement `adapter.CommandMenuController` on the instance type; freezing the registry automatically advertises the `commands.sync` capability. Core handles per-language splitting, ownership, and automatic or manual mode. Each method operates on one whole menu (scope plus language) and returns platform errors in full:

```go
package component

import (
	"context"
	"sync"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/command"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

var _ adapter.CommandMenuController = (*menuInstance)(nil)

type menuKey struct {
	scopeType command.MenuScopeType
	chatID    string
	userID    string
	lang      string
}

type menuInstance struct {
	adapter.Instance
	autoSync bool
	clearOff bool
	mu       sync.RWMutex
	menus    map[menuKey][]adapter.CommandMenuEntry
}

func (i *menuInstance) CommandMenuConfig() adapter.CommandMenuConfig {
	return adapter.CommandMenuConfig{
		AutoSyncCommands:       i.autoSync,
		ClearCommandsOnDisable: i.clearOff,
	}
}

func (i *menuInstance) SetCommandMenu(_ context.Context, menu adapter.CommandMenu) *errcode.Error {
	if menu.Scope.Type != command.MenuDefault && menu.Scope.Type != command.MenuChat {
		return errcode.Unsupported.Errorf("menu scope %q is not supported", menu.Scope.Type)
	}
	key := menuKey{menu.Scope.Type, menu.Scope.ChatID, menu.Scope.UserID, menu.LanguageCode}
	i.mu.Lock()
	i.menus[key] = append([]adapter.CommandMenuEntry(nil), menu.Commands...)
	i.mu.Unlock()
	return nil
}

func (i *menuInstance) GetCommandMenu(_ context.Context, scope adapter.CommandMenuScope, languageCode string) ([]adapter.CommandMenuEntry, *errcode.Error) {
	key := menuKey{scope.Type, scope.ChatID, scope.UserID, languageCode}
	i.mu.RLock()
	entries := append([]adapter.CommandMenuEntry(nil), i.menus[key]...)
	i.mu.RUnlock()
	return entries, nil
}

func (i *menuInstance) DeleteCommandMenu(_ context.Context, scope adapter.CommandMenuScope, languageCode string) *errcode.Error {
	key := menuKey{scope.Type, scope.ChatID, scope.UserID, languageCode}
	i.mu.Lock()
	delete(i.menus, key)
	i.mu.Unlock()
	return nil
}
```

For plugin-side menu management, see [Platform command menus](../tutorial/commands.md#platform-command-menus).
