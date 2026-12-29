---
title: Lifecycle and Message Hooks
description: Manage plugin startup, readiness, activation, sleep, and shutdown callbacks, and intercept inbound and outbound messages.
---

## Lifecycle callbacks {#lifecycle-callbacks}

Startup runs `OnStart` → `OnReady` → `OnActivated`. Idle shutdown runs `OnSleep` before `OnStop`; all other shutdowns run `OnStop` directly. Register each callback at most once; the SDK manages opening and closing the plugin's SQLite database.

| Callback | When | Purpose |
| --- | --- | --- |
| `OnStart` | After config and database are ready, before receiving messages | Validate config and initialize local clients or caches; errors fail startup |
| `OnReady` | Immediately before receiving messages | Probe upstream dependencies; errors fail activation |
| `OnActivated` | Background goroutine after activation (Core calls allowed) | Send startup notices, sync dynamic operations, run background loops |
| `OnSleep` | Before `OnStop` during idle hibernation only | Persist in-memory state prior to sleeping |
| `OnStop` | Before the Wire Session closes | Close connections and release resources |

```go title="lifecycle.go"
package plugin

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/kv"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func New(notifySession string) *sdk.Plugin {
	p := sdk.NewPlugin()

	var client *http.Client
	var endpoint string

	p.OnStart(func(ctx context.Context) error {
		endpoint = p.Config().String("endpoint")
		if endpoint == "" {
			return errors.New("endpoint is required")
		}
		client = &http.Client{Timeout: 10 * time.Second}
		return nil
	})

	p.OnReady(func(ctx context.Context) error {
		req, err := http.NewRequestWithContext(ctx, http.MethodHead, endpoint, nil)
		if err != nil {
			return err
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		return resp.Body.Close()
	})

	p.OnActivated(func(ctx context.Context) {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := send.Text(ctx, notifySession, "Still running."); err != nil {
					slog.Warn("send heartbeat failed", "error", err)
				}
			}
		}
	})

	p.OnSleep(func(ctx context.Context) error {
		return kv.Set(ctx, "last_sleep", []byte(time.Now().UTC().Format(time.RFC3339)))
	})

	p.OnStop(func(ctx context.Context) error {
		if client != nil {
			client.CloseIdleConnections()
		}
		return nil
	})

	return p
}
```

- `OnStart` and `OnReady` cannot send messages or call Core services that require activation; place those in `OnActivated`.
- On shutdown, the SDK cancels the `OnActivated` context and waits for it to return before calling `OnSleep` (on idle stop) and `OnStop`.

## Message hooks

Hooks intercept inbound events and outbound messages for filtering, auditing, or rewriting. Multiple hooks in the same phase execute in ascending `Priority` order (default `0`). Keep hooks fast because they run on every message.

### Before processing: BeforeEvent {#before-processing-beforeevent}

Register `p.BeforeEvent(...)` to intercept events before dispatch. Conversation handlers receive `*sdk.BeforeEventContext`. Account handlers such as those for `event.BotOnline` receive `*sdk.AccountBeforeEventContext`.

Runs before any handler. Return a modified copy to rewrite the payload, `nil` to keep it unchanged, or call `c.StopPropagation()` to halt routing:

```go title="before_event.go"
package plugin

import (
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerBeforeEvent(p *sdk.Plugin) {
	p.BeforeEvent(event.MessageCreated).Priority(-100).
		Handle(func(c *sdk.BeforeEventContext, e *message.CreatedPayload) (*message.CreatedPayload, error) {
			if strings.Contains(e.Chain.Text(), "spam") {
				c.StopPropagation()
				return nil, nil
			}
			return nil, nil
		})
}
```

### Before and after sending: BeforeSend and AfterSend

Core runs `BeforeSend` hooks across active plugins before sending or editing a message (return `nil, nil` to preserve the chain), and runs `AfterSend` once delivery completes:

```go title="send_hooks.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerSendHooks(p *sdk.Plugin) {
	p.BeforeSend().Priority(10).
		Handle(func(c *sdk.SendContext, to string, chain message.Chain) (message.Chain, error) {
			slog.Debug("outgoing message", "session", to, "segments", len(chain))
			return nil, nil
		})

	p.AfterSend().
		Handle(func(c *sdk.SendContext, to string, res *message.SendResult, sendErr error) error {
			if sendErr != nil {
				slog.Warn("send failed", "to", to, "error", sendErr)
			}
			return nil
		})
}
```

To add a footer only to your own plugin's replies, format the reply inside the handler instead of installing a global `BeforeSend` hook.

For Agent run, request, and compaction hooks, see [AI Hooks](agent-hooks.md).
