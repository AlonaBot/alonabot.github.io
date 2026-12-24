# AlonaBot Documentation

Canonical domain vocabulary for AlonaBot v0.7.0 documentation, diagrams, and interactive walkthroughs.

## Language

### Runtime & Components

**Core**:
The single host process (`alonabot`) that owns component lifecycles, identity and permission boundaries, event routing, message delivery, storage generations, and administration APIs.
_Avoid_: Server, daemon, backend

**Component**:
An independently installable unit managed by Core: Plugin, Adapter, Agent, or WebUI.
_Avoid_: Module, extension

**Plugin**:
A component that provides bot capabilities such as commands, event handlers, services, scheduled jobs, tools, or HTTP pages.
_Avoid_: Add-on, script

**Adapter**:
A component that bridges one chat platform to Core, hosting all configured instances of that platform in its process.
_Avoid_: Connector, driver

**Adapter Instance**:
One configured bot account on a platform, identified by its instance ID (e.g. `tg1`). In introductory user docs, may be glossed once as "bot account" ("机器人账号").
_Avoid_: Account (in protocol/SDK contexts), bot client

**Agent**:
A component that provides LLM conversations, tool loops, proactive turns, embeddings, and shared model access (`@agent`) for other plugins.
_Avoid_: AI plugin

**WebUI**:
The browser management console served by Core as static assets with an optional backend process.
_Avoid_: Dashboard-only static page

**Standalone Bot**:
A single Adapter instance started directly in a host Go process via `adapter.NewBot`, without installing a full Core data directory.
_Avoid_: Embedded Core

**In-process Mode**:
Running code-registered components in the same Go process as Core (via `embedded.New()` or `plugintest`), while installed native packages still run as isolated processes.
_Avoid_: Single-binary mode

### Connections & Conversations

**Wire Session**:
One authenticated protocol 3.0 connection between a component process and Core, lasting for a single process run.
_Avoid_: Chat session, SID

**Conversation (SID)**:
A chat place addressed by `instance:type:chatID[#topic]` (for example `main:group:-100123#45`), returned by `c.Session()` in the Go SDK.
_Avoid_: Wire Session, channel connection

### Generations, Config & Hibernation

**Generation**:
A committed combination of a component's program, its initial generation config, and its managed SQLite database. Created on install, update, restart-required config change, or rollback.
_Avoid_: Config revision, hot reload version

**Candidate**:
An uncommitted Generation prepared on a cloned managed database during an update, reload, or restart-required config change. Discarded untouched if preparation fails before commit.
_Avoid_: Staging plugin, draft version

**Active Config**:
Core's currently confirmed base configuration for a component, including secret paths and corrections, preserved across normal restarts and idle wakes.
_Avoid_: Generation config

**Config Revision**:
A monotonic version number tracking edits and hot-reload publications of Active Config, independent of program Generations.
_Avoid_: Generation ID

**Journal**:
A durable record in `state.sqlite` tracking an in-flight Candidate's identity, phase, and resource references so Core can clean up or recover after a crash.
_Avoid_: Write-ahead log, audit log

**Suspended Hydration**:
Core's ability on restart to validate installed packages and committed route snapshots, restoring copy, operation catalogs, and timers while keeping sleep-capable components `SUSPENDED` until needed.
_Avoid_: Cold boot, lazy install

**Profile**:
A named set of configuration overrides (access rules, prefixes, reply mode, tool policies, Agent settings) resolved across global, instance, and conversation scopes.
_Avoid_: Preset, template

### Messaging & Archiving

**Message Chain**:
An ordered list of typed Segments representing one logical message.
_Avoid_: Message array

**Receipt**:
Core's structured outbound delivery result summarizing logical send status (`SendAccepted`, `SendUnknown`, failures) alongside physical platform message handles and segment indexes.
_Avoid_: Send ACK

**Message Archive**:
Core's shared conversation history (`history.sqlite`), explicitly enabled per Profile, storing inbound messages, platform-confirmed outbound text, and platform pulls.
_Avoid_: Agent memory

**Platform Pull**:
An explicit component request asking an Adapter instance to fetch historical messages from the upstream platform using platform pagination tokens distinct from archive cursors.
_Avoid_: Sync, backfill

**Recall Tombstone**:
A deletion marker recording only conversation and message IDs after a recall, outliving message body retention so delayed replays or pulls cannot resurrect deleted text.
_Avoid_: Soft delete

**Media Grant**:
A scoped token issued by Core authorizing a receiving Wire Session to read managed media (and optionally send to a specific target).
_Avoid_: Media URL, file token

### Agent Turns, Tools & Observability

**Turn**:
One queued, executed, and automatically delivered Agent conversation cycle in a target chat SID, identified by `run_id`.
_Avoid_: Prompt call, chat request

**Turn Handle**:
The SDK handle (`turn.Handle`) used to inspect status, stream events, wait for results, cancel, queue a `FollowUp` turn, or `Steer` an active turn.
_Avoid_: Job handle

**Tool Operation Key**:
A persistent policy identity composed of component ID and full operation name (such as `agent/shell` or `mcp/server/tool`) that remains stable across display-name changes.
_Avoid_: Tool display name

**Always-visible Tool**:
A tool whose full definition is shown to the model immediately rather than deferred for on-demand tool search.
_Avoid_: Public tool

**Trace & Span**:
A root invocation (`trace_id`) and its derived execution or wait steps (`span_id`) stored in `trace.sqlite` and linked automatically to `slog` records.
_Avoid_: Request log

**Execution Record**:
A structured record of an Agent run's context, tool steps, responses, and model token usage stored under tiered retention rules.
_Avoid_: Debug log
