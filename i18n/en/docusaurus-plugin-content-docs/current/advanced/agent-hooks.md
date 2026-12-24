---
title: AI Hooks
description: Intercept or observe 6 Agent execution stages—runs, model requests, and compaction—using sdk/agent/hook.
---

`sdk/agent/hook` and its `compact` subpackage define 6 Agent stages. Register modifying hooks with `p.AgentHook(phase, id)` and read-only observers with `p.AgentObserver(phase, id)`. Each `id` must be stable and non-empty (lowercase letters, digits, underscores, or dots). Both builders support `.Priority(n)` (lower runs first) and `.Optional()` (allow skipping on call errors). Handlers receive `*sdk.AgentHookContext` with caller, user, and session identity.

| Stage | Registration | Input / Output | Purpose |
| --- | --- | --- | --- |
| `hook.BeforeRun` | `p.AgentHook` | `RunInput` → `RunPatch` | Edit initial run request, add run-scoped injections, or skip a turn silently (`Skip: true`) |
| `hook.BeforeRequest` | `p.AgentHook` | `RequestInput` → `RequestPatch` | Inspect persona/injections, replace per-request persona/model/tools/messages, upsert or delete injections |
| `hook.OnResponse` | `p.AgentObserver` | `ResponseOutcome` | Observe model responses, including partial output and failures |
| `hook.AfterRun` | `p.AgentObserver` | `RunOutcome` | Observe confirmed steps, deliveries, skip status, and whether history was written |
| `compact.Before` | `p.AgentHook` | `compact.Input` → `compact.Patch` | Append summary focus paragraphs before compaction |
| `compact.After` | `p.AgentObserver` | `compact.Outcome` | Observe records removed by a published checkpoint and its summary |

## Run and request stages: `BeforeRun` and `BeforeRequest`

`BeforeRun` can inspect `in.Metadata` from `turn.Run` and return `Skip: true` to end a conversation turn before any model call. `RunPatch.Request` is a `*hook.RunRequestPatch`: set only the fields to replace and the rest keep their values. For example, `&hook.RunRequestPatch{Fallback: new(false)}` only disables model fallback. In `BeforeRequest`, `in.Request.Persona` holds the current persona, `in.Injection(pluginID, key)` looks up a specific injection, and `in.SystemText()` returns the assembled system prompt. `RequestPatch.Persona` overrides the persona for this request only, while `Injections` applies `hook.Upsert` or `hook.Delete` at `hook.Request` or `hook.Run` scope:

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

## Compaction stages: `compact.Before` and `compact.After`

Automatic compaction (`compact.Auto`) and manual `/compact` (`compact.Manual`, where `Meta.RunID` is empty) both run these stages:

- `compact.Before` runs after selecting candidate records (and may recur if model fallback re-selects records). In `compact.Summary` mode, non-empty `AppendFocus` is appended under the plugin's ID after user focus; `compact.Trim` drops records directly and ignores `AppendFocus`. A required hook failure aborts compaction unless `.Optional()` is set. Internal summary requests skip `BeforeRequest` and `OnResponse`.
- `compact.After` runs synchronously after publishing a checkpoint. `out.Records` contains only removed records (`out.Summary` is empty for `compact.Trim`), and observer errors leave the checkpoint intact.

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook/compact"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.AgentHook(compact.Before, "memory").Optional().Handle(
		func(c *sdk.AgentHookContext, in compact.Input) (compact.Patch, error) {
			if in.Mode != compact.Summary {
				return compact.Patch{}, nil
			}
			return compact.Patch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AgentObserver(compact.After, "memory").Handle(
		func(c *sdk.AgentHookContext, out compact.Outcome) error {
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
