---
title: Glossary
description: Canonical domain terminology used across AlonaBot v0.7.0 documentation, aligned with the Core glossary.
---

This page defines AlonaBot's canonical domain terms and disambiguates commonly confused pairs such as **Wire Session** vs **Conversation (SID)** and **Generation** vs **Config Revision**.

## Runtime and components

| Term | Meaning |
| --- | --- |
| **Core** | The single host process and routing hub (`alonabot`) managing component lifecycles, identity and permissions, routing, delivery, archiving, generations, observability, and the Admin API |
| **Component** | An independently installable unit with one of four roles: Plugin, Adapter, Agent, or WebUI |
| **Plugin** | A component providing bot features: commands, events, scheduled jobs, RPC services, tools, or HTTP pages |
| **Adapter** | A component connecting one chat platform to Core, hosting all configured instances of that platform in one process |
| **Adapter Instance** | One configured bot account on a platform (e.g. `tg1`); introductory pages may gloss it as "bot account" |
| **Agent** | A component providing multi-model AI chat, tool loops, proactive turns, memory, and shared `@agent` model services |
| **WebUI** | Browser management console served by Core as static assets with an optional backend process |
| **Official / Preinstalled component** | Components listed in official registries; preinstalled ones ship with bundled distributions and install on first boot |
| **In-process mode** | Running code-registered components inside the same Go process as Core (`embedded.New()` or `plugintest`); installed native packages still run in separate processes |
| **Standalone Bot** | A single Adapter instance launched directly in a Go host via `adapter.NewBot` |
| **Data directory** | Root directory (`data/` by default) holding Core config, SQLite databases, component generations, and logs |

## Connections, identity, and conversations

| Term | Meaning |
| --- | --- |
| **Wire Session** | One authenticated Component Protocol 3.0 connection between a component process and Core, created per process run. **Distinct from chat conversation SID** |
| **Conversation (SID)** | A chat location (DM, group, or topic) formatted `instance:type:chatID[#topic]`. In the Go SDK, `c.Session()` and `turn.Request.Session` refer to this chat SID |
| **Actor / Target** | Core-rebuilt trusted event actor identity and message destination |
| **Bot admin** | A chat user listed in Core's `admins` setting, authorized for admin-only commands and shared group controls |
| **Admin token** | Credential for WebUI login and the Admin API, separate from chat-level bot admins |

## Routing, messaging, and archiving

| Term | Meaning |
| --- | --- |
| **Handler** | User function handling commands, events, buttons, RPCs, jobs, or hooks |
| **Context** | First Handler parameter `c` implementing `context.Context`, carrying trusted identity, config snapshot, and SDK actions; expires when the callback returns |
| **Argument binding** | Parsing command arguments into Handler parameters or struct fields using `arg` tags |
| **Event payload** | Typed data carried by an event, such as `message.CreatedPayload` |
| **Message Chain** | Ordered sequence of Segments representing one logical message |
| **Independent / Attached segment** | Independent segments can be sent on their own; attached segments (quotes, buttons) bind to accompanying content |
| **Receipt** | Structured outbound result summarizing physical sends and logical status (`SendAccepted` vs `SendUnknown`) |
| **Rule** | Predicate determining whether a Handler should process a message |
| **Command availability (`AvailableWhen`)** | Dynamic predicate deciding whether a command is listed and callable for a given trusted actor and conversation |
| **Hook** | Interception or observation point in message delivery (`PreEvent`/`BeforeSend`/`AfterSend`) or AI execution |
| **Media Grant** | Scoped token issued by Core authorizing a receiving Wire Session to read managed media (and optionally send to a specific target) |
| **Message Archive** | Shared conversation history (`history.sqlite`), enabled per Profile, storing inbound messages, platform-confirmed outbound text, and platform pulls |
| **Platform Pull** | Explicit component request asking an Adapter instance to fetch upstream platform history using platform pagination tokens distinct from archive cursors |
| **Recall Tombstone** | Deletion marker storing only conversation and message IDs after recall, outliving body retention so delayed replays or pulls cannot resurrect deleted text |

## Generations, config, and hibernation

| Term | Meaning |
| --- | --- |
| **Generation** | A committed combination of a component's program, **initial generation config**, and managed SQLite database. Created on install, update, restart-required config change, or rollback—**not by hot config edits** |
| **Candidate** | Uncommitted Generation prepared on a cloned managed database; discarded untouched if preparation fails before commit |
| **Active Config** | Core's currently confirmed base configuration and secret paths, reused across normal restarts and idle wakes |
| **Config Revision** | Monotonic version number for Active Config concurrency checks and hot-reload publications, independent of Generations |
| **Journal** | Transaction record in `state.sqlite` tracking an in-flight Candidate for crash cleanup and recovery |
| **Suspended Hydration** | Core verifying packages and committed route snapshots on restart to restore copy, operation catalogs, and timers while keeping components `SUSPENDED` until needed |
| **Profile** | Named overrides (access rules, prefixes, reply mode, tool policies, Agent settings) resolved across global, instance, and conversation scopes |
| **Config field / Secret** | Settings declared in `plugin_config_schema.json`; `secret` fields are masked in UI |

## Collaboration, Agent, and observability

| Term | Meaning |
| --- | --- |
| **Service (RPC) / Broadcast (PubSub)** | Unary or streaming plugin-to-plugin calls (RPC) and best-effort topic notifications (PubSub) |
| **Subplugin** | Modular unit splitting one plugin's code by feature |
| **Tool / Always-visible tool** | Capability callable by AI; `Visible` chooses immediate full schema display vs on-demand loading via tool search |
| **Tool Operation Key** | Persistent policy identity (`componentID/fullOpName`, e.g. `mcp/files/write`) stable across display-name changes |
| **Turn / Turn Handle** | One queued, executed, and automatically delivered Agent conversation cycle (`run_id`); `turn.Handle` supports status, events, result, cancel, `FollowUp`, and `Steer` |
| **Trace / Span** | Root invocation (`trace_id`) and derived execution/wait steps (`span_id`), automatically linked with `slog` records |
| **Execution Record** | Structured Agent run context, tool steps, responses, and model token usage stored in `trace.sqlite` under tiered retention |
| **Capture Gap** | Explicit marker indicating missing or unrecoverable trace/log spans due to rotation or load shedding |
| **Protocol 3.0 Platform Vocabulary** | Typed **Definitions** project into **Declarations**, bind to **Implementations** via a frozen **Registry**, and follow **Format Policies** |
| **Terminal chat / Package** | Interactive local CLI chat in `alonabot run`; component archive built by `alonabot pack` |
