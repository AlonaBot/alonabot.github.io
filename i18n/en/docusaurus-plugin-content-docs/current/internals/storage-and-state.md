---
title: State ownership, storage, and config resolution
description: Responsibilities of Core's three SQLite databases, plugin storage boundaries, Active Config revisions, and Profile resolution order.
---

AlonaBot assigns every piece of persistent state a single clear owner. Core owns runtime metadata, traces, and generations; components read and write only their own managed database or self-managed directory.

## Data directory and database layout

Inside the data directory (default `data/`):

| Path | Owner | Contents | Rollback & retention |
| --- | --- | --- | --- |
| `core_config.json` | Operator & Core | Core listen address, admins, render service, log capture and retention, download settings | Plain JSON config |
| `core.lock` | Core | File lock ensuring only one Core runs against a data directory | Held while Core runs |
| `state.sqlite` | Core | Installed components, generations and Candidate Journals, Active Config and Revisions, Profiles, permissions and tool policies, Adapter instances and receive cursors | Core state DB; never opened directly by components |
| `trace.sqlite` | Core | Traces, Spans, Agent execution record bodies/previews, and model usage summaries | Tiered retention trims bodies/previews; usage summaries retained long-term |
| `runtime/reply.sqlite` | Core | Runtime message reference and reply correlation index | Ephemeral runtime state |
| `plugins/<ID>/` | Core structure / Plugin tables | Per-generation binaries, config snapshots, and **managed SQLite database** | Cloned on candidate updates; covered by `rollback` |
| `plugin_data/<ID>/` | Plugin only | Self-managed caches, files, or external assets | **Not covered by generation rollback** |
| `logs/` | Core | Rotated log volumes and log location index | Rotated by Core |

## Ownership boundaries

- **Core never touches plugin tables**: Core creates, clones, and backs up managed SQLite files under `plugins/<ID>/`, but never reads or mutates plugin business tables. Within a plugin, `sdk/sqlitedb` and `sdk/gormdb` share the same managed database connection.
- **Plugins never touch Core databases**: Components access authorized data strictly through Wire Session services (`sdk/config`, `sdk/kv`) rather than opening `state.sqlite`, `trace.sqlite`, or `runtime/reply.sqlite`.
- **Instance isolation**: Receive cursors, conversation SIDs, and Profile bindings are keyed per Adapter instance in `state.sqlite`.

## Active Config and Revisions

Component configuration has three distinct representations in Core:

1. **Config Schema (`plugin_config_schema.json`)**: Declares field types, defaults, validation rules, `hot` reload flags, and `secret` redaction markers.
2. **Active Config and Revision**: Core stores the confirmed base configuration and secret paths with a monotonic `revision` number for optimistic concurrency checks. Successful hot updates advance `revision`; normal restarts and idle wakes reuse Active Config.
3. **Generation Initial Config**: The config snapshot committed when a Generation was created. Restored only when manually rolling back to that Generation via `alonabot plugin rollback`.

:::tip Snapshot consistency
Inside a Handler, `config.Config` (and struct binding) reads an immutable snapshot captured when the invocation started. Mid-flight hot reloads never cause torn reads across fields.
:::

## Profile resolution precedence

Conversation-scoped behavior—command prefixes, reply formatting, conversation access rules, tool policies, and Agent model/persona overrides—is controlled by **Profiles**.

When an event arrives or an outbound message is sent, Core resolves the effective Profile from most specific to most general:

```text
Conversation binding (specific group / DM / topic SID)
  ↓ falls back when unset
Instance binding (specific Adapter instance, e.g. tg1)
  ↓ falls back when unset
Global default Profile
```

Core stores Profile-to-preset bindings and field overrides separately in `state.sqlite`. Each invocation selects the component’s preset and applies its valid overrides to the base configuration. Profiles that share a preset retain independent component switches.

- **Immediate effect**: Editing a Profile or reassigning a conversation takes effect on the very next invocation without restarting any component.
- **Security separation**: Bot admin privileges always come from Core's `admins` list, independent of conversation Profile overrides.
