---
title: Component startup and updates
description: Startup and shutdown stages, and recovery after a failed update.
---

import UpdateFlow from "@site/static/img/diagrams/en/update-flow.svg";

## Startup order

Core prepares, commits, and activates separate-process plugins in order:

| Stage | Core and plugin responsibilities | Plugin callbacks |
| --- | --- | --- |
| Prepare | Connect, pass configuration and database details, load configuration, run migrations, and validate the complete route registration | `New`, `OnConfigLoad`, migrations, `OnStart` |
| Commit | Persist the prepared result and set the candidate generation as Active | |
| Activate | Check readiness, acknowledge activation, and open business calls | `OnReady`, `OnActivated` |

A preparation failure discards the candidate. During an update Core resumes the previous generation and database. An `OnReady` failure after commit leaves the new generation Active and marks it Degraded. Core can restart that generation. Put background work that calls Core in `OnActivated`. Handlers may already be running at that point.

## Shutdown order

| Step | Action |
| --- | --- |
| 1 | Stop delivering new messages |
| 2 | Wait a few seconds for active Handlers |
| 3 | Cancel and await `OnActivated`, then run `OnSleep` on idle shutdown and `OnStop` |
| 4 | Exit the process |

Shutdown has a deadline, 10 seconds by default. Core terminates the process if it expires.

## Crash recovery

Core restarts unexpectedly exited plugins. Three consecutive exits within 5 minutes disable the plugin and report an issue in logs and management. Re-enable it after fixing the cause.

A Handler panic is recovered and logged. The call fails while the plugin continues running.

## Failed update recovery

A generation stores a component's executable, configuration, and database state.

Core prepares updates on a database copy:

<div className="doc-diagram-scroll"><UpdateFlow className="doc-diagram" /></div>

Configuration changes that need a restart use the same prepare-and-commit flow. Changes to hot fields alone are validated and applied in the current process.

Use `alonabot rollback <ID> <generation-ID>` for manual rollback. Find retained generation IDs in WebUI. After confirmation, Core creates a new generation and database copy from the target, restoring its executable, configuration, and database. Data written after the target is discarded.

Recovery covers framework-managed databases. Plugin-managed files and external databases require their own recovery procedure.

Development projects run by `alonabot run` use one database file directly on each restart.

## Applying configuration

Use WebUI to apply pending configuration to a running plugin. When all changed fields are `hot`, the SDK calls `OnConfigChanged` and publishes the new snapshot on success. In-flight Handlers retain the snapshot captured on entry. Changes requiring a restart take effect when the candidate generation commits. See [Hot configuration updates](../tutorial/config.md#apply-changes-without-restarting).

[Session profile](../advanced/profiles.md) changes take effect on the next call.

## Idle hibernation

With [memory saving](../usage/settings.md#save-memory) enabled, installed plugins and agents eligible under the policy can stop when idle. Commands, events, services, tools, due tasks, and HTTP requests can wake the same generation. Wakeup reuses the current database, skips migrations, and runs `OnStart`, `OnReady`, and `OnActivated` again.

`sleep_capable` defaults to `true`. Set it to `false` in the component manifest if the plugin must stay resident. Under the automatic policy, HTTP, hook, Raw, PubSub subscriptions, and persistent event routes keep a component resident.
