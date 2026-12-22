---
title: Core architecture and component model
description: How Core coordinates components, isolated vs in-process execution boundaries, and the trust model.
---

import ArchitectureDiagram from "@site/static/img/diagrams/en/architecture.svg";

Core (`alonabot`) is the single host process and routing hub of AlonaBot. Platform connectors, business features, AI conversations, and the management console are independent components installed and replaced on demand, all communicating with Core over the same component protocol.

## Components and roles

<div className="doc-diagram-scroll"><ArchitectureDiagram className="doc-diagram" /></div>

| Role | Responsibilities | Process model | Official components |
| --- | --- | --- | --- |
| **Core** | Component lifecycles, identity and permission boundaries, event routing and backpressure, outbound delivery and archiving, media grants, config and generations, scheduling, observability, Admin API | Single host process | `AlonaBot` |
| **Adapter** | Connects one or more bot instances (accounts) on a chat platform to Core, reports events, executes sends and platform actions | One process per Adapter component, hosting all its configured instances | `alonabot-adapter-telegram`, `alonabot-adapter-onebot11`, `alonabot-adapter-qq` |
| **Plugin** | Registers commands, events, hooks, RPC services, scheduled jobs, tools, and HTTP pages | One process per plugin (supports idle hibernation) | `alonabot-plugin-builtin`, community plugins |
| **Agent** | Provides multi-model chat, tool loops, proactive turns, memory, MCP, Skills, and shared model calls (`@agent`) | Same isolated process model as plugins | `alonabot-agent` |
| **WebUI** | Browser management console talking to Core via the Admin API and SSE streams | Static assets served by Core, with an optional backend process | `alonabot-webui` |

HTML rendering is handled by an external rendering service: Core stores only the `render` toggle, endpoint, and token, while components read current settings via [`sdk/render`](../advanced/render.md) and call the renderer directly.

## Why process isolation

Native components run in separate processes managed by Core by default:

- **Fault isolation**: A crashing plugin never takes down Core or other plugins. Handler panics are recovered by the SDK; unexpected process exits are automatically restarted by Core.
- **Dependency independence**: Plugins and Adapters can use conflicting library versions—or implement Protocol 3.0 in another language altogether.
- **Independent upgrades and rollback**: Updating one component does not stop others. Managed SQLite migrations run on a candidate clone and roll back cleanly if preparation fails before commit.
- **Idle hibernation**: Sleep-capable components exit when idle to free memory and wake automatically when work arrives.
- **Clear attribution**: Memory usage, logs, and traces map directly to component process boundaries.

## In-process mode and standalone bots

Alongside isolated native processes, AlonaBot supports two embedded execution modes:

| Entry point | Runtime shape | Typical use |
| --- | --- | --- |
| `alonabot run` | Launches the plugin or Adapter under development as a separate process, with optional terminal chat | Local development and hot reload |
| `embedded.New()` / `plugintest` | **In-process mode**: code-registered components run in the same Go process as Core, while installed native packages still run as isolated processes | Embedding a bot in an existing Go app; automated integration tests |
| `adapter.NewBot` | **Standalone Bot**: starts a single Adapter instance directly inside a Go process without a full Core data directory | Lightweight single-platform bots or custom hosts |

See [Embedded and standalone modes](../tutorial/embedded.md) and [Run an Adapter standalone](../tutorial/standalone-adapter.md).

## Trust and security boundaries

Core enforces four explicit trust boundaries:

1. **Native components are trusted code**: Plugins, Adapters, and Agents run as local executables under the same OS user as Core. Process isolation limits blast radius rather than acting as a security sandbox—install only trusted components.
2. **Plugin web pages are untrusted**: Plugin-served UI renders inside browser sandbox iframes and cannot access WebUI management credentials.
3. **Adapter claims and platform users are untrusted**: Core verifies instance ownership and rebuilds event IDs, actor identities, and platform permissions on every inbound event. Bot admin status comes strictly from Core settings, never from group admin roles or Adapter payloads.
4. **Management credentials vs bot admins**: WebUI login and Admin API calls require the admin token (or admin session), which is separate from the chat-level `admins` list.

## Next reading

- Follow a command from inbound checks through wake-up to outbound receipts in [Event routing, backpressure, and delivery](routing-and-delivery.md).
- Learn how hot config revisions differ from candidate generations and hibernation in [Lifecycle, hibernation, and generations](lifecycle.md).
- Inspect Core's four databases and Profile resolution order in [State ownership, storage, and config resolution](storage-and-state.md).
