---
title: AI Hooks
description: Intercept or observe 10 Agent execution stages—runs, model requests, text rewriting, tool calls, and compaction—using phase-specific Plugin and SubPlugin methods.
---

`Plugin` and `SubPlugin` expose 10 phase-specific Agent hook and observer methods, with payload and patch types defined in `sdk/agent/hook` and `sdk/agent/hook/compact`. Each registration defaults to its stage service name (such as `agent.hook.beforerequest`). When one plugin registers multiple hooks in the same stage, append a phase-scoped suffix with `.ID("...")` (lowercase ASCII letters, digits, underscores, or dots; full service name at most 64 bytes). Every builder supports `.Priority(n)` (lower runs first) and `.Optional()` (allow skipping on call errors). Handlers receive `*sdk.AgentHookContext` with caller, user, and session identity.

| Registration | Kind | Input / Output | Purpose |
| --- | --- | --- | --- |
| `p.BeforeAgentRun()` | Modify | `hook.RunInput` → `hook.RunPatch` | Edit initial run request, add run-scoped injections, or skip a turn silently (`Skip: true`) |
| `p.BeforeAgentRequest()` | Modify | `hook.RequestInput` → `hook.RequestPatch` | Inspect persona/injections, replace per-request persona/model/tools/messages, upsert or delete injections |
| `p.RewriteAgentResponse()` | Modify | `hook.ResponseInput` → `hook.ResponsePatch` | Rewrite the text of a one-shot response |
| `p.RewriteAgentStream()` | Modify | `hook.StreamInput` → `hook.StreamPatch` | Rewrite streamed text before delivery |
| `p.BeforeAgentToolCall()` | Modify | `hook.ToolCallInput` → `hook.ToolCallPatch` | Edit tool arguments or block the call |
| `p.AfterAgentToolCall()` | Modify | `hook.ToolResultInput` → `hook.ToolResultPatch` | Rewrite the tool result shown to the model |
| `p.OnAgentResponse()` | Observe | `hook.ResponseOutcome` | Observe rewritten model responses, including partial output and failures |
| `p.AfterAgentRun()` | Observe | `hook.RunOutcome` | Observe confirmed steps, deliveries, skip status, and whether history was written |
| `p.BeforeAgentCompact()` | Modify | `compact.Input` → `compact.Patch` | Append summary focus paragraphs before compaction |
| `p.AfterAgentCompact()` | Observe | `compact.Outcome` | Observe records removed by a published checkpoint and its summary |

## Run and request stages: `BeforeAgentRun` and `BeforeAgentRequest`

`InjectionChange.Scope` controls lifetime and `Position` controls placement. Keep stable instructions in the default `hook.System`. Use `hook.Turn` for references after the current input and before tool exchanges, or `hook.RequestEnd` for live data after the latest tool results. Both keep the system prompt stable for prompt caching.

Check `in.Meta.InjectionPositions` before using either placement. If Agent lacks support, the SDK returns `errcode.FailedPrecondition` for a `hook.Upsert` targeting either position.

`BeforeAgentRun` can inspect `in.Metadata` from `turn.Run` and return `Skip: true` to end a conversation turn before any model call. `RunPatch.Request` is a `*hook.RunRequestPatch`: set only the fields to replace and the rest keep their values. For example, `&hook.RunRequestPatch{Fallback: new(false)}` only disables model fallback. In `BeforeAgentRequest`, `in.Request.Persona` holds the current persona, `in.Injection(pluginID, key)` looks up a specific injection, and `in.SystemText()` returns the assembled system prompt. `RequestPatch.Persona` overrides the persona for this request only, while `Injections` applies `hook.Upsert` or `hook.Delete` at `hook.Request` or `hook.Run` scope:

```go title="run_and_request.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerRunAndRequestHooks(p *sdk.Plugin) {
	p.BeforeAgentRun().Priority(-10).Handle(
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

	p.BeforeAgentRequest().ID("group_style").Handle(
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

## Text rewriting stages: `RewriteAgentResponse` and `RewriteAgentStream`

`RewriteAgentResponse` edits the text returned by `llm.Generate` once. `RewriteAgentStream` edits text in conversations, proactive turns, scheduled jobs, `agent.Run`, and streaming generation. Reasoning and tool calls bypass it.

For each request that produces text, `RewriteAgentStream` receives one `hook.Start`, one or more `hook.Delta` calls, and one `hook.End`:

- **Call frequency**: Agent merges model output before calling the hook. In scheduled jobs and on platforms that cannot edit messages, `Delta` runs once with the complete text. Elsewhere, the first text is processed at once, then at most once per second. Remaining text is processed as soon as the model requests a tool or finishes.
- **Words split across batches**: A word may span two `Delta` calls. Keep the trailing fragment in `State`, process it with the next batch, and emit what remains at `End`. State is separate for each hook and request. Returning `nil` clears it.
- **Multiple hooks**: The output of one hook is joined into a single `Delta` for the next. Empty output skips that call.
- **Interruption**: If the request fails, is canceled, or is interrupted by follow-up input, unprocessed text is discarded and `hook.Abort` replaces `End`. Its output is ignored.

If the hooks remove all text, the turn ends silently without an empty-response notice.

```go title="rewrite.go"
package plugin

import (
	"encoding/json"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

const secretWord = "SECRET"

func registerRewriteHooks(p *sdk.Plugin) {
	p.RewriteAgentResponse().Handle(
		func(c *sdk.AgentHookContext, in hook.ResponseInput) (hook.ResponsePatch, error) {
			text := strings.ReplaceAll(in.Response.Text, secretWord, "[redacted]")
			return hook.ResponsePatch{Text: &text}, nil
		},
	)

	p.RewriteAgentStream().Handle(
		func(c *sdk.AgentHookContext, in hook.StreamInput) (hook.StreamPatch, error) {
			if in.Phase != hook.Delta && in.Phase != hook.End {
				return hook.StreamPatch{}, nil
			}
			var held string
			if len(in.State) > 0 {
				if err := json.Unmarshal(in.State, &held); err != nil {
					return hook.StreamPatch{}, err
				}
			}
			text := strings.ReplaceAll(held+in.Text, secretWord, "[redacted]")
			held = ""
			if in.Phase == hook.Delta {
				// The text may end with the start of the word, so decide in the next batch.
				for n := len(secretWord) - 1; n > 0; n-- {
					if strings.HasSuffix(text, secretWord[:n]) {
						held = secretWord[:n]
						text = strings.TrimSuffix(text, held)
						break
					}
				}
			}
			state, err := json.Marshal(held)
			return hook.StreamPatch{Texts: []string{text}, State: state}, err
		},
	)
}
```

## Tool call stages: `BeforeAgentToolCall` and `AfterAgentToolCall`

`BeforeAgentToolCall` runs before argument validation, tool policy, and user confirmation. It covers plugin tools, MCP tools, built-in tools, and platform actions:

- Return `Arguments` to replace the arguments. Later hooks see the change.
- Return `Block: true` to block the call. The model receives an error with `Reason`. The first block wins and later hooks do not run.
- Add `Terminate: true` to a block to skip the rest of the batch and end the turn. Pending follow-up input is still processed.
- `Block` cannot be combined with `Arguments`, and `Terminate` requires `Block`. Other combinations return `errcode.InvalidArgument`.

`AfterAgentToolCall` runs after a tool succeeds or fails. It replaces only the text shown to the model and the history summary. `Raw`, `Failure`, images, and delivery receipts stay intact. Blocked and skipped calls do not trigger it.

```go title="tool_hooks.go"
package plugin

import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerToolHooks(p *sdk.Plugin) {
	p.BeforeAgentToolCall().Handle(
		func(c *sdk.AgentHookContext, in hook.ToolCallInput) (hook.ToolCallPatch, error) {
			switch in.Call.Name {
			case "alonabot-plugin-support/delete_ticket":
				if c.IsGroup() {
					return hook.ToolCallPatch{Block: true, Reason: "Tickets can only be deleted in private chats."}, nil
				}
			case "alonabot-plugin-search/query":
				var args map[string]any
				if err := json.Unmarshal(in.Call.Arguments, &args); err != nil {
					return hook.ToolCallPatch{}, err
				}
				args["limit"] = 5
				raw, err := json.Marshal(args)
				return hook.ToolCallPatch{Arguments: new(json.RawMessage(raw))}, err
			}
			return hook.ToolCallPatch{}, nil
		},
	)

	p.AfterAgentToolCall().Handle(
		func(c *sdk.AgentHookContext, in hook.ToolResultInput) (hook.ToolResultPatch, error) {
			text := []rune(in.Result.Text)
			if len(text) <= 2000 {
				return hook.ToolResultPatch{}, nil
			}
			return hook.ToolResultPatch{Text: new(string(text[:2000]) + "\n...[truncated]")}, nil
		},
	)
}
```

A tool can also end the turn itself after succeeding. See [End the turn from a tool](tools.md#end-the-turn-from-a-tool).

## Observer stages: `OnAgentResponse` and `AfterAgentRun`

Observers cannot mutate execution; if one returns an error, Agent logs it and continues invoking remaining observers:

```go title="observers.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerObservers(p *sdk.Plugin) {
	p.OnAgentResponse().Handle(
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

	p.AfterAgentRun().Handle(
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

## Compaction stages: `BeforeAgentCompact` and `AfterAgentCompact`

Automatic compaction (`compact.Auto`) and manual `/compact` (`compact.Manual`, where `Meta.RunID` is empty) both run these stages:

- `BeforeAgentCompact` runs after selecting candidate records (and may recur if model fallback re-selects records). In `compact.Summary` mode, non-empty `AppendFocus` is appended under the plugin's ID after user focus; `compact.Trim` drops records directly and ignores `AppendFocus`. A required hook failure aborts compaction unless `.Optional()` is set. Internal summary requests skip `BeforeAgentRequest`, `OnAgentResponse`, and the text rewriting hooks.
- `AfterAgentCompact` runs synchronously after publishing a checkpoint. `out.Records` contains only removed records (`out.Summary` is empty for `compact.Trim`), and observer errors leave the checkpoint intact.

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook/compact"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.BeforeAgentCompact().Optional().Handle(
		func(c *sdk.AgentHookContext, in compact.Input) (compact.Patch, error) {
			if in.Mode != compact.Summary {
				return compact.Patch{}, nil
			}
			return compact.Patch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AfterAgentCompact().Handle(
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
