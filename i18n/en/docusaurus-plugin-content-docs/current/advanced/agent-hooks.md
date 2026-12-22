---
title: AI Hooks
description: Intercept or observe all 10 Agent execution stages—runs, model requests, streams, tool calls, and compaction—using sdk/agent/hook.
---

`sdk/agent/hook` defines 10 Agent stages. Register modifying hooks with `p.AgentHook(phase, id)` and read-only observers with `p.AgentObserver(phase, id)`. Each `id` must be stable and non-empty (lowercase letters, digits, underscores, or dots). Both builders support `.Priority(n)` (lower runs first) and `.Optional()` (allow skipping on call errors). Handlers receive `*sdk.AgentHookContext` with caller, user, and session identity.

| Stage | Registration | Input / Output | Purpose |
| --- | --- | --- | --- |
| `BeforeRun` | `p.AgentHook` | `RunInput` → `RunPatch` | Edit initial run request, add run-scoped injections, or skip a turn silently (`Skip: true`) |
| `BeforeRequest` | `p.AgentHook` | `RequestInput` → `RequestPatch` | Inspect persona/injections, replace per-request persona/model/tools/messages, upsert or delete injections |
| `RewriteResponse` | `p.AgentHook` | `ResponseInput` → `ResponsePatch` | Rewrite completed non-streaming response text |
| `RewriteStream` | `p.AgentHook` | `StreamInput` → `StreamPatch` | Stateful streaming rewrite across `Start`, `Delta`, `End`, and `Abort` phases |
| `BeforeToolCall` | `p.AgentHook` | `ToolCallInput` → `ToolCallPatch` | Edit tool JSON arguments before schema and policy checks |
| `AfterToolCall` | `p.AgentHook` | `ToolResultInput` → `ToolResultPatch` | Rewrite the tool result text shown to the model |
| `OnResponse` | `p.AgentObserver` | `ResponseOutcome` | Observe rewritten model responses, including partial output and failures |
| `AfterRun` | `p.AgentObserver` | `RunOutcome` | Observe confirmed steps, deliveries, skip status, and whether history was written |
| `BeforeCompact` | `p.AgentHook` | `CompactInput` → `CompactPatch` | Append summary focus paragraphs before compaction |
| `AfterCompact` | `p.AgentObserver` | `CompactOutcome` | Observe records removed by a published checkpoint and its summary |

## Run and request stages: `BeforeRun` and `BeforeRequest`

`BeforeRun` can inspect `in.Metadata` from `agent.RunTurn` and return `Skip: true` to end a conversation turn before any model call. In `BeforeRequest`, `in.Request.Persona` holds the current persona, `in.Injection(pluginID, key)` looks up a specific injection, and `in.SystemText()` returns the assembled system prompt. `RequestPatch.Persona` overrides the persona for this request only, while `Injections` applies `hook.Upsert` or `hook.Delete` at `hook.Request` or `hook.Run` scope:

```go title="run_and_request.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerRunAndRequestHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeRun, "guard").Priority(-10).Handle(
		func(c *sdk.AgentHookContext, in hook.RunInput) (hook.RunPatch, error) {
			if in.Metadata["silent_check"] == "true" && len(in.Inputs) == 0 {
				return hook.RunPatch{Skip: true}, nil
			}
			return hook.RunPatch{
				Injections: []hook.InjectionChange{{
					Op:    hook.Upsert,
					Key:   "run_rules",
					Scope: hook.Run,
					Text:  "Cite ticket IDs when referencing support cases.",
				}},
			}, nil
		},
	)

	p.AgentHook(hook.BeforeRequest, "persona_and_style").Handle(
		func(c *sdk.AgentHookContext, in hook.RequestInput) (hook.RequestPatch, error) {
			if prev, ok := in.Injection("alonabot-plugin-memory", "profile"); ok {
				slog.Debug("found memory injection", "len", len(prev.Text))
			}
			slog.Debug("effective system prompt", "bytes", len(in.SystemText()))

			patch := hook.RequestPatch{}
			if c.IsGroup() {
				briefPersona := "You are a concise group assistant."
				patch.Persona = &briefPersona
				patch.Injections = []hook.InjectionChange{{
					Op:    hook.Upsert,
					Key:   "group_style",
					Scope: hook.Request,
					Text:  "Keep replies under three sentences.",
				}}
			}
			return patch, nil
		},
	)
}
```

## Response rewrite stages: `RewriteResponse` and `RewriteStream`

Use `RewriteResponse` for completed non-streaming replies, and `RewriteStream` for streaming output across `hook.Start`, `hook.Delta`, `hook.End`, and `hook.Abort` using `State` (`json.RawMessage`, cleared when `nil`) scoped to the hook and `RequestID`:

```go title="rewrite.go"
package plugin

import (
	"encoding/json"
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

type streamBuffer struct {
	Pending string `json:"pending"`
}

func registerRewriteHooks(p *sdk.Plugin) {
	p.AgentHook(hook.RewriteResponse, "trim").Handle(
		func(c *sdk.AgentHookContext, in hook.ResponseInput) (hook.ResponsePatch, error) {
			trimmed := strings.TrimSpace(in.Response.Text)
			return hook.ResponsePatch{Text: &trimmed}, nil
		},
	)

	p.AgentHook(hook.RewriteStream, "redact_secret").Handle(
		func(c *sdk.AgentHookContext, in hook.StreamInput) (hook.StreamPatch, error) {
			switch in.Phase {
			case hook.Start:
				raw, _ := json.Marshal(streamBuffer{})
				return hook.StreamPatch{State: raw}, nil
			case hook.Delta:
				var buf streamBuffer
				_ = json.Unmarshal(in.State, &buf)
				combined := strings.ReplaceAll(buf.Pending+in.Text, "SECRET", "[redacted]")
				raw, _ := json.Marshal(streamBuffer{})
				return hook.StreamPatch{Texts: []string{combined}, State: raw}, nil
			case hook.End:
				var buf streamBuffer
				_ = json.Unmarshal(in.State, &buf)
				if buf.Pending != "" {
					return hook.StreamPatch{Texts: []string{buf.Pending}}, nil
				}
				return hook.StreamPatch{}, nil
			case hook.Abort:
				if in.Failure != nil {
					slog.Warn("stream aborted", "request_id", in.Meta.RequestID, "code", in.Failure.Code)
				}
				return hook.StreamPatch{}, nil
			default:
				return hook.StreamPatch{}, nil
			}
		},
	)
}
```

## Tool call stages: `BeforeToolCall` and `AfterToolCall`

`BeforeToolCall` may only replace arguments, which Agent still validates against the tool's schema and policy. `AfterToolCall` replaces only the text shown to the model while preserving `in.Result.Raw`:

```go title="tool_hooks.go"
package plugin

import (
	"encoding/json"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerToolHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeToolCall, "default_limit").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolCallInput) (hook.ToolCallPatch, error) {
			if in.Call.Name != "alonabot-plugin-search/query" {
				return hook.ToolCallPatch{}, nil
			}
			var args map[string]any
			if err := json.Unmarshal(in.Call.Arguments, &args); err != nil {
				return hook.ToolCallPatch{}, nil
			}
			if _, ok := args["limit"]; !ok {
				args["limit"] = 5
				raw, err := json.Marshal(args)
				if err != nil {
					return hook.ToolCallPatch{}, err
				}
				patched := json.RawMessage(raw)
				return hook.ToolCallPatch{Arguments: &patched}, nil
			}
			return hook.ToolCallPatch{}, nil
		},
	)

	p.AgentHook(hook.AfterToolCall, "truncate").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolResultInput) (hook.ToolResultPatch, error) {
			if len(in.Result.Text) <= 2000 {
				return hook.ToolResultPatch{}, nil
			}
			short := strings.TrimSpace(in.Result.Text[:2000]) + "\n...[truncated]"
			return hook.ToolResultPatch{Text: &short}, nil
		},
	)
}
```

## Observer stages: `OnResponse` and `AfterRun`

Observers cannot mutate execution; if one returns an error, Agent logs it and continues invoking remaining observers:

```go title="observers.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerObservers(p *sdk.Plugin) {
	p.AgentObserver(hook.OnResponse, "metrics").Handle(
		func(c *sdk.AgentHookContext, out hook.ResponseOutcome) error {
			slog.Info("model response observed",
				"request_id", out.Meta.RequestID,
				"model", out.Response.Model,
				"stop_reason", out.Response.StopReason,
				"failed", out.Failure != nil,
			)
			return nil
		},
	)

	p.AgentObserver(hook.AfterRun, "audit").Handle(
		func(c *sdk.AgentHookContext, out hook.RunOutcome) error {
			slog.Info("agent run finished",
				"run_id", out.Meta.RunID,
				"steps", len(out.Result.Steps),
				"deliveries", len(out.Deliveries),
				"skipped", out.Skipped,
				"history_written", out.HistoryWritten,
			)
			return nil
		},
	)
}
```

## Compaction stages: `BeforeCompact` and `AfterCompact`

Automatic compaction (`hook.CompactAuto`) and manual `/compact` (`hook.CompactManual`, where `Meta.RunID` is empty) both run these stages:

- `BeforeCompact` runs after selecting candidate records (and may recur if model fallback re-selects records). In `hook.CompactSummary` mode, non-empty `AppendFocus` is appended under the plugin's ID after user focus; `hook.CompactTrim` drops records directly and ignores `AppendFocus`. A required hook failure aborts compaction unless `.Optional()` is set. Internal summary requests skip `BeforeRequest` and `OnResponse`.
- `AfterCompact` runs synchronously after publishing a checkpoint. `out.Records` contains only removed records (`out.Summary` is empty for `CompactTrim`), and observer errors leave the checkpoint intact.

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeCompact, "memory").Optional().Handle(
		func(c *sdk.AgentHookContext, in hook.CompactInput) (hook.CompactPatch, error) {
			if in.Mode != hook.CompactSummary {
				return hook.CompactPatch{}, nil
			}
			return hook.CompactPatch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AgentObserver(hook.AfterCompact, "memory").Handle(
		func(c *sdk.AgentHookContext, out hook.CompactOutcome) error {
			slog.Info("checkpoint published",
				"session", out.Meta.Session,
				"trigger", out.Trigger,
				"mode", out.Mode,
				"removed_records", len(out.Records),
			)
			return nil
		},
	)
}
```

For single-shot generation see [Calling Models](llm.md); for tool loops and proactive turns see [Agent SDK](agent-sdk.md).
