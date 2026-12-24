---
title: Execution governance, tool confirmation, and observability
description: How Core connects Trace/Span observability, Agent execution records and model usage, live task management, tool confirmation/voiding, and restricted rendering.
---

import ExecutionConfirmFlow from "@site/src/components/ExecutionConfirmFlow";

When plugins and the AI Agent execute tools or platform actions, Core acts as both the **governance layer** and **observability backbone**: every call is traceable, sensitive operations require approval and can be voided or cancelled, and model consumption is measured under tiered retention.

## Execution, confirmation, and persistence flow

<ExecutionConfirmFlow />

## Traces, Spans, and log attribution

- **Root calls and derived spans**: Every inbound event, scheduled job, or trigger starts a root Trace identified by `trace_id` (multiple roots from one event correlate via event ID). Routing, RPCs, sends, and tool invocations record `span_id` steps with parent links.
- **Automatic log attribution**: Standard `log/slog` calls inside Handlers and their spawned goroutines are automatically tagged with component ID and `trace_id`, appearing side-by-side with spans in WebUI. Even if trace persistence is disabled, component attribution remains intact.
- **Log locations and capture gaps**: Log files rotate in indexed volumes. If rotation, load shedding, or truncation causes missing trace data, Core surfaces explicit **Capture gaps** and advances log location revisions so pagers and live streams invalidate cleanly rather than silently dropping entries.

## Agent execution records and model usage

When the official Agent finishes a model or tool loop, it reports two payloads to Core over isolated internal services (persisted in `trace.sqlite`):

1. **Execution records**: Controlled by `core_config.json` capture flags (`capture_context`, `capture_response`, `capture_tools`), allowing admins to inspect full prompt context, tool steps, and responses by `trace_id`.
2. **Model usage statistics**: Tracks `InputTokens`, `OutputTokens` (which includes `ReasoningTokens`), and cache tokens (`CacheReadTokens` / `CacheWriteTokens`, included in `InputTokens`).
   - **Tiered retention**: Raw bodies (`body_max_age_days`), previews (`preview_max_age_days`), and execution records (`execution_max_age_days`) age out automatically on separate schedules, while aggregated model usage remains available long-term.
   - **Self-query and admin views**: Chat users can query their own usage; administrators inspect system-wide breakdowns via WebUI or `/api/v3/usage`.

See [Settings](../usage/settings.md) for exact configuration keys.

## Tool policies, live tasks, and confirmation voiding

When a model invokes a plugin tool, MCP tool, or Adapter platform action, Core matches its persistent **Tool Operation Key** (`componentID/fullOpName`, e.g. `mcp/files/write`) against the active Profile's three-state policy:

| Policy | Core behavior |
| --- | --- |
| `allow` | Executes immediately (platform actions default to `allow`; tighten sensitive actions before enabling Agent) |
| `confirm` | Pauses the call and prompts the trusted actor or WebUI with a summary and effect level (`ReadOnly`, `Write`, `Destructive`) |
| `deny` | Rejects the call with `PERMISSION_DENIED` |

### Live tasks and automatic voiding

- **Live task management**: Active Agent turns register as live tasks visible in WebUI and `/api/v3/execution/tasks`, where admins can inspect status or cancel a running turn.
- **Approval and voiding**: Pending confirmations can be approved or denied in chat by the trusted actor or in WebUI (`/api/v3/execution/confirmations/{id}`). If the parent turn cancels, times out, or ends unexpectedly, Core **voids** the pending confirmation so late clicks can never execute stale actions.
- **Background jobs**: Non-interactive background tasks without a trusted interactive actor cannot satisfy `confirm` and are denied automatically.
- **Internal service isolation**: Core's internal reporting, usage, and confirmation-void services are restricted to authorized system components; arbitrary plugins cannot forge execution records or tamper with another task's confirmations.

## HTML rendering service boundary

Core centrally manages the rendering service toggle, endpoint, and token (see [HTML rendering](../advanced/render.md)):

- **Direct data plane**: `sdk/render` fetches current settings over the active Wire Session and calls the rendering backend directly with connection pooling, keeping large image bytes off the Wire Session.
- **Restricted rendering (`Restricted`)**: Rendering untrusted model-generated content requires `Restricted: true` with `Engine: render.Chromium` and forbids `Assets` and `BaseURL`. Before sending the document, the SDK checks `/healthz` for the `restricted` capability and fails fast with `FAILED_PRECONDITION` if unsupported, preventing script execution and LAN/loopback probing.
