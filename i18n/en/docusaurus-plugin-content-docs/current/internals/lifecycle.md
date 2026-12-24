---
title: Lifecycle, hibernation, and generations
description: Three-phase startup contracts, hot config revisions vs candidate generations, Journal crash recovery, and Suspended Hydration.
---

import LifecycleGenerations from "@site/src/components/LifecycleGenerations";
import UpdateFlow from "@site/static/img/diagrams/en/update-flow.svg";

Core uses two orthogonal mechanisms to keep upgrades safe and memory bounded: **Config Revisions** apply hot config edits in place, **Generations** atomically switch binaries, initial config, and managed databases, and **Suspended Hydration** lets idle components release all process memory without losing routes or timers.

## Interactive walkthrough

<LifecycleGenerations />

## Three-phase startup and callbacks

When Core starts an isolated component process, it advances through **Prepare → Commit → Activate**:

| Phase | Core & component work | Component callbacks | Failure behavior |
| --- | --- | --- | --- |
| **Prepare** | Opens an authenticated Wire Session, delivers active config and DB spec; component loads config, runs managed SQLite migrations, and validates full route registration | `New` → `OnConfigLoad` → migrations → `OnStart` | Discards candidate and DB clone; updates immediately restore the prior generation untouched |
| **Commit** | Persists route snapshot and preparation output, marks candidate `Active`, closes the Journal transaction | — | Crashes before commit are cleaned up from the Journal on next Core startup |
| **Activate** | Runs readiness checks and opens traffic for commands, events, RPC, and HTTP | `OnReady` → `OnActivated` | If `OnReady` fails, the committed generation remains `Active` in `Degraded` state and can be restarted or rolled back |

- Do not send messages or call active-only Core services inside `OnStart` or `OnReady`. Place Core calls and long-running background loops in `OnActivated`.
- Handlers may run concurrently as soon as `OnActivated` starts; during shutdown, Core cancels the `OnActivated` context and waits for it to return.

## Graceful shutdown and crash recovery

Core stops a component in four steps (default overall deadline: 10 seconds before forced termination):

1. Stops routing new messages, RPC calls, or scheduled tasks to the component.
2. Drains in-flight Handlers.
3. Cancels and waits for `OnActivated`; if triggered by idle hibernation, runs `OnSleep`, then `OnStop`.
4. Process exits and closes the Wire Session.

**Failure handling**:

- Panics inside a Handler are recovered by the SDK, logged, and fail only that invocation while the process keeps running.
- Unexpected process exits are restarted automatically by Core. **Three consecutive crashes within 5 minutes** disable the component to stop crash loops and surface an alert in logs and WebUI.

## Hot config revisions vs candidate generations

Configuration changes and package updates follow distinct paths:

| Change | New Generation? | Process restart? | Effective behavior |
| --- | --- | --- | --- |
| Only `hot` config fields changed | **No** (advances Config `Revision`) | No | Calls `OnConfigChanged`; on success publishes a new snapshot while in-flight Handlers keep their entry snapshot |
| Package upgrade, explicit reload, or non-`hot` config change | **Yes** (prepares a `Candidate`) | Yes | Clones managed SQLite and prepares on the clone; commits as new `Active` generation |
| Profile edit (per-instance / per-conversation override) | No | No | Takes effect on the next invocation |

### Candidate updates and Journal crash recovery

<div className="doc-diagram-scroll"><UpdateFlow className="doc-diagram" /></div>

Before starting a candidate upgrade or restart-required config change, Core writes a **Journal** entry in `state.sqlite` recording the candidate's identity, phase, and resource paths:

- **Pre-commit failure**: Discards the cloned database and restarts the previous generation; the original database is untouched.
- **Core crash mid-update**: On restart, Core reads unfinished Journal records and cleans up orphaned clones automatically.
- **Manual rollback**: `alonabot plugin rollback <ID> <generationID>` creates a new generation using the target generation's program, **initial generation config**, and a fresh clone of its managed database. Data written to the managed DB after that target generation is not carried forward.
- **Boundary**: Generation protection covers **managed SQLite databases only**. Files written under `plugin_data/<ID>/` or external databases are not rolled back. Development runs (`alonabot run`) use a single database file without generation cloning.

## Idle hibernation and Suspended Hydration

With [save memory](../usage/settings.md#save-memory) enabled, eligible installed Plugins and Agents transition to `SUSPENDED` after idling and exit to free memory:

- **Suspended Hydration**: While hibernating, Core retains the component's committed route snapshot, localized copy, dynamic operation catalog, and timers. **Even after Core itself restarts**, Core verifies packages and snapshots to restore metadata while keeping components `SUSPENDED` until needed.
- **On-demand wake**: Incoming commands, events, RPCs, tool calls, due jobs, or HTTP requests trigger the Waker, which starts the active generation on its existing database (skipping migrations), runs `OnStart` → `OnReady` → `OnActivated`, re-verifies generation, routes, and permissions, and dispatches the call.
- **Always-on conditions**: `sleep_capable` defaults to `true`; set it to `false` in the manifest for always-on plugins. Under the automatic policy, registering HTTP routes, message hooks, Raw listeners, PubSub subscriptions, or continuous event routes keeps a component resident.
