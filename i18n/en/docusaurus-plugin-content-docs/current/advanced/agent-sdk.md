---
title: Agent SDK
description: Run Agent tool loops, proactive conversation turns, and read-only session context queries.
---

When single-shot generation ([`sdk/llm`](llm.md)) is not enough, `sdk/agent` provides three higher-level capabilities. For durable objectives see [Agent Goals](agent-goals.md); for lifecycle interception see [AI Hooks](agent-hooks.md).

| Entry point | Purpose |
| --- | --- |
| `agent.Run` / `agent.RunStream` | Execute a model and tool loop and return the result to your plugin without automatic chat delivery |
| `agent.RunTurn` / `agent.GetTurn` | Queue a conversation **Turn** in a target chat SID with automatic platform delivery, live events, status queries, cancellation, steering, and follow-ups |
| `agent.GetContext` | Read a session's persona, Agent history, summary, archived messages, and model details without starting a run |

## Tool loop

`agent.Run` executes a multi-step model and tool loop and returns `agent.RunResult` (`RunID`, `Text`, `Steps`, and reported token totals). Set `RunRequest.Tools` to `nil` to allow all tools accessible to the caller, specify `Names` to restrict by full `plugin_id/name`, or pass `&agent.ToolSelection{}` to disable tools.

Use `agent.RunStream(ctx, req, onEvent)` for live progress across `agent.TextDelta` (`Text`), `agent.ToolStarted` (`Call`), and `agent.ToolFinished` (`Result`). Returning an error from `onEvent` cancels the call; a `nil` callback returns `errcode.InvalidArgument`:

```go title="run.go"
package plugin

import (
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/llm"
)

func lookupWeather(c *sdk.CommandContext, city string) error {
	result, err := agent.Run(c, agent.RunRequest{
		Input: llm.Request{
			Messages: []llm.Message{{
				Role: llm.RoleUser,
				Text: "Check the weather in " + city + " and summarize it in one sentence.",
			}},
		},
		Tools: &agent.ToolSelection{Names: []string{"weather/lookup"}},
	})
	if err != nil {
		return err
	}
	for _, step := range result.Steps {
		if step.Kind == agent.ToolStep && step.Tool != nil && step.Tool.Failure != nil {
			slog.Warn("tool step failed", "tool", step.Tool.Call.Name, "code", step.Tool.Failure.Code)
		}
	}
	return c.Reply(result.Text)
}

func streamAnalysis(c *sdk.CommandContext, prompt string) error {
	var out strings.Builder
	req := agent.RunRequest{
		Input: llm.Request{Messages: []llm.Message{{Role: llm.RoleUser, Text: prompt}}},
	}
	result, err := agent.RunStream(c, req, func(event agent.RunEvent) error {
		switch event.Kind {
		case agent.TextDelta:
			out.WriteString(event.Text)
		case agent.ToolStarted:
			slog.Info("tool started", "tool", event.Call.Name, "call_id", event.Call.CallID)
		case agent.ToolFinished:
			slog.Info("tool finished", "tool", event.Result.Call.Name, "failed", event.Result.Failure != nil)
		}
		return nil
	})
	if err != nil {
		if out.Len() > 0 {
			_ = c.Reply(out.String())
		}
		return err
	}
	return c.Reply(result.Text)
}
```

## Proactive turns: RunTurn and Turn handles

`agent.RunTurn` queues an automatically delivered conversation turn in a chat SID and returns a **Turn Handle** (`agent.Turn`) storing only the `run_id`. After a reload, reconnect from the owning plugin with `agent.GetTurn(ctx, id)`.

`TurnRequest` accepts `Session` (omit in chat handlers, required in background tasks), `Input` (`message.Chain` with automatic media grants), `Instruction` (one-turn direction), and `Metadata` (annotations passed to `BeforeRun`).

| Method | Purpose |
| --- | --- |
| `turn.ID()` | Return `run_id` locally with no RPC |
| `turn.Status(ctx)` | Query phase: `TurnQueued`, `TurnRunning`, `TurnPendingDelivery`, `TurnCompleted`, `TurnSilent`, `TurnFailed`, `TurnCancelled`, `TurnInterrupted` |
| `turn.Events(ctx, fn)` | Stream live `agent.TurnEvent` (`RunEvent` plus `TurnOutputReady`, `TurnSent`, `TurnEnded`) without replay |
| `turn.Result(ctx)` | Wait for `agent.TurnResult` (keeps candidate `Run`/`Model` separate from platform `Deliveries`) |
| `turn.Cancel(ctx)` | Ask Agent to stop further work while keeping prior effects |
| `turn.Steer(ctx, chain)` | Offer input to the running turn; returns `SteerAccepted`, `SteerConsumed`, or `SteerRejected` |
| `turn.FollowUp(ctx, chain)` | Queue a new turn in the same chat (inside a tool handler for the same chat, return before waiting on the new turn) |

```go title="turn.go"
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/kv"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func runDailySummary(c *sdk.TaskContext, sessionSID string) error {
	turn, err := agent.RunTurn(c, agent.TurnRequest{
		Session:     sessionSID,
		Input:       message.Chain{message.Text("Daily standup notes are ready.")},
		Instruction: "Summarize today's highlights in three bullet points.",
		Metadata:    map[string]string{"source": "daily-summary"},
	})
	if err != nil {
		return err
	}
	if err := kv.Set(c, "turn/"+sessionSID, []byte(turn.ID())); err != nil {
		return err
	}

	if err := turn.Events(c, func(e agent.TurnEvent) error {
		switch e.Kind {
		case agent.TurnOutputReady:
			slog.Info("turn output ready", "run_id", e.RunID, "len", len(e.Text))
		case agent.TurnSent:
			if e.Delivery != nil {
				slog.Info("turn delivery", "accepted_len", len(e.Delivery.Accepted), "unknown", e.Delivery.Unknown)
			}
		case agent.TurnEnded:
			slog.Info("turn ended", "run_id", e.RunID, "status", e.Status)
		}
		return nil
	}); err != nil {
		return err
	}

	res, err := turn.Result(c)
	for _, d := range res.Deliveries {
		if d.Unknown || d.Accepted != d.Text {
			slog.Warn("partial or uncertain delivery", "run_id", turn.ID(), "unknown", d.Unknown)
		}
	}
	return err
}

func steerOrFollowUp(c *sdk.CommandContext, note string) error {
	rawID, ok, err := kv.Get(c, "turn/"+c.Session())
	if err != nil || !ok {
		return c.Reply("No active turn found for this chat.")
	}
	turn, err := agent.GetTurn(c, string(rawID))
	if err != nil {
		return err
	}
	status, err := turn.Status(c)
	if err != nil {
		return err
	}
	slog.Debug("active turn status", "run_id", turn.ID(), "status", status)

	input := message.Chain{message.Text(note)}
	receipt, err := turn.Steer(c, input)
	if err != nil {
		return err
	}
	if receipt == agent.SteerRejected {
		next, err := turn.FollowUp(c, input)
		if err != nil {
			return err
		}
		if err := kv.Set(c, "turn/"+c.Session(), []byte(next.ID())); err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Queued follow-up turn %s.", next.ID()))
	}
	return c.Reply(fmt.Sprintf("Steered turn %s (%s).", turn.ID(), receipt))
}

func cancelActiveTurn(c *sdk.CommandContext) error {
	rawID, ok, err := kv.Get(c, "turn/"+c.Session())
	if err != nil || !ok {
		return err
	}
	turn, err := agent.GetTurn(c, string(rawID))
	if err != nil {
		return err
	}
	return turn.Cancel(c)
}
```

## Read session context: GetContext

`agent.GetContext(ctx, agent.ContextRequest{Session: ...})` reads session state without starting a run or writing history (omit `Session` in chat handlers; required in background jobs; gated by `hook_allowed_plugins`).

| Field | Meaning |
| --- | --- |
| `PersonaName`, `PersonaPrompt` | Current persona ID and system prompt |
| `Summary`, `RecentMessages` | Compressed summary and recent `[]llm.Message` (empty for background jobs with only a group SID when `member_sessions` is enabled) |
| `ArchiveAvailable`, `ArchivedMessages` | Archive toggle and oldest-first `[]agent.HistoryMessage` (check `ArchiveAvailable` first; unmarshal `Chain` as `message.Chain`) |
| `ConfiguredModel`, `LastUsedModel`, `ReasoningEffort` | Configured model, last actually used model, and reasoning effort |

```go title="context.go"
package plugin

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func inspectSession(c *sdk.CommandContext) error {
	ctxData, err := agent.GetContext(c, agent.ContextRequest{})
	if err != nil {
		return err
	}

	var b strings.Builder
	fmt.Fprintf(&b, "Persona: %s | Model: %s\n", ctxData.PersonaName, ctxData.ConfiguredModel)
	fmt.Fprintf(&b, "Recent Agent messages: %d\n", len(ctxData.RecentMessages))
	if ctxData.ArchiveAvailable {
		fmt.Fprintf(&b, "Archived messages: %d\n", len(ctxData.ArchivedMessages))
		for _, item := range ctxData.ArchivedMessages {
			var chain message.Chain
			if err := json.Unmarshal(item.Chain, &chain); err != nil {
				return err
			}
			fmt.Fprintf(&b, "- %s: %s\n", item.DisplayName, chain.Text())
		}
	}
	return c.Reply(b.String())
}
```
