---
title: Lifecycle and Hooks
description: Manage startup and shutdown, and intercept message handling and sending.
---

## Lifecycle callbacks

Use lifecycle callbacks to manage connections and background tasks:

```go
func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	var client *http.Client

	p.OnStart(func(ctx context.Context) error {
		client = &http.Client{Timeout: 10 * time.Second}
		return nil
	})

	p.OnStop(func(ctx context.Context) error {
		client.CloseIdleConnections()
		return nil
	})

	p.Command("fetch").Handle(func(c *sdk.CommandContext) error {
		// Use client here
		return c.Reply("ok")
	})

	return p
}
```

| Callback | When | Purpose |
| --- | --- | --- |
| `OnStart` | After configuration and database preparation, before receiving messages | Establish connections, load data, validate configuration |
| `OnReady` | Before the plugin can receive messages | Check readiness. An error fails activation. |
| `OnActivated` | Once business calls can be received | Call Core, send notifications, run background work |
| `OnSleep` | During idle hibernation, before `OnStop` | Save state before sleeping |
| `OnStop` | Before stopping | Close connections and stop background goroutines |

- An error from `OnStart` fails startup and appears in logs and management. Validate configuration here to catch errors before handling messages.
- Register each callback once.
- Use `OnStart` and `OnReady` for initialization and readiness checks. Make sends and other calls that require activation in `OnActivated`.
- The framework opens and closes the database.

### Background goroutines

Send a status message every hour to the SID in `session`. Core starts this callback after activation. On shutdown, it cancels `ctx` and waits for the callback to exit before running `OnSleep` on idle shutdown and then `OnStop`.

```go
p.OnActivated(func(ctx context.Context) {
    ticker := time.NewTicker(time.Hour)
    defer ticker.Stop()

    for {
        select {
        case <-ctx.Done():
            return
        case <-ticker.C:
            if err := send.SendText(ctx, session, "Still running."); err != nil {
                slog.Warn("send status", "error", err)
            }
        }
    }
})
```

## Message Hooks

Hooks run around message processing and sending, for filtering, metrics, and rewriting.

### Before processing: PreEvent

Runs before any Handler and can modify or stop a message:

```go
	p.PreEvent(event.MessageCreated).
		Handle(func(c *sdk.PreEventContext, e *message.CreatedPayload) (*message.CreatedPayload, error) {
			if strings.Contains(e.Chain.Text(), "spam") {
				c.StopPropagation()
			}
			return nil, nil
		})
```

Return `nil` to leave it unchanged. `c.StopPropagation()` prevents all Handlers from receiving the message.

### Before sending: BeforeSend

Before sending or editing a message, Core runs `BeforeSend` hooks from active plugins. A hook can rewrite messages from other plugins. This example logs the segment count and returns `nil, nil` to keep the chain intact:

```go
	p.BeforeSend().
		Handle(func(c *sdk.BeforeSendContext, to string, chain message.Chain) (message.Chain, error) {
			c.Logger().Debug("outgoing message", "session", to, "segments", len(chain))
			return nil, nil
		})
```

To sign only your plugin's replies, call `c.Reply("Done.\n— sent by todo bot")` in the reply Handler.

### After sending: AfterSend

```go
	p.AfterSend().
		Handle(func(c *sdk.AfterSendContext, to string, _ *message.SendResult, sendErr error) error {
			if sendErr != nil {
				c.Logger().Warn("send failed", "to", to, "error", sendErr)
			}
			return nil
		})
```

### Ordering

Hooks run in ascending `Priority` order; the default is 0:

```go
p.PreEvent(event.MessageCreated).Priority(-100).Handle(filter)
```

Keep Hooks fast: they add work to every message.

## AI Hook

`sdk/agent/hook` provides Hooks for model and tool execution:

| Stage | Purpose |
| --- | --- |
| `BeforeRun`, `BeforeRequest` | Adjust runs and model input |
| `RewriteResponse`, `RewriteStream` | Rewrite complete responses or streaming deltas |
| `BeforeToolCall`, `AfterToolCall` | Adjust tool arguments and results |
| `BeforeCompact`, `AfterCompact` | Add summary priorities and observe published checkpoints |

Register on the plugin with a stable ID and use `Priority` for ordering within a stage. Handlers receive `*sdk.AgentHookContext`, which exposes the caller, user and chat identity. See [Calling models](llm.md) for generation entry points.

The request view exposes the current persona prompt in `Persona` and the injected sections in model order in `Injections`. Read one section with `Injection(pluginID, key)` or the assembled prompt with `SystemText()`. Request hooks can replace the persona for the current request.

### Context compaction

Automatic compaction and manual `/compact` use the same hooks. Manual requests set `Meta.Session` and leave `RunID` empty. Register handlers with stable, nonempty IDs:

```go
p.AgentHook(hook.BeforeCompact, "memory").Optional().Handle(focus)
p.AgentObserver(hook.AfterCompact, "memory").Handle(remember)
```

1. After selecting records, Agent calls `BeforeCompact` in hook order. `hook.CompactInput.Records` contains text, media placeholders, and tool summaries. `Focus` holds the user's priorities and `Contributions` lists earlier plugins' additions. Model fallback may trigger another selection and another call.
2. Return `hook.CompactPatch{AppendFocus: "Preserve delivery paths"}` to append a paragraph labeled with the plugin ID after the user's focus and `compression_prompt`. An empty string adds nothing. A required hook error stops compaction; `.Optional()` allows it to continue. `CompactTrim` drops records and ignores added priorities. Internal summary requests skip `BeforeRequest` and `OnResponse`.
3. Once a checkpoint is published, Agent calls `AfterCompact` synchronously. `hook.CompactOutcome.Records` contains only the records removed from context. `Summary` is empty for trimming. Invalidated checkpoints trigger no notification. Observer errors leave published checkpoints intact.
