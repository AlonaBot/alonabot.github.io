---
title: Plugin conventions
description: Requirements to check before publishing a plugin.
---

Review resource usage, storage, logging, and lifecycle before publishing. Official plugins follow the same conventions.

## Memory usage

Each enabled plugin is a running program. Owners may install dozens on a small server.

- **Import only necessary packages.** Prefer the standard library, including `net/http`.
- **Use shared model access.** Call through Agent with [`sdk/ai/llm`](../advanced/llm.md) instead of embedding vendor SDKs.
- **Defer expensive initialization.** Load large files and establish connections in lifecycle callbacks or on first use, rather than package variables or `init`.
- **Bound in-memory caches.** Store large datasets in a database or files.
- **Prefer `sdk/sqlitedb`.** It uses about 1.5 MiB less memory than `sdk/gormdb`.
- **Import SDK packages by feature.** The root `sdk` package provides the plugin object, Handler contexts, and registration methods; packages you do not import are not linked. Public v0.7.0 subpackages are:
  - Core and runtime: `sdk/component`, `sdk/config`, `sdk/errcode`, `sdk/i18n`, `sdk/options`, `sdk/packages`, `sdk/debug`
  - Messaging, routing, and UI: `sdk/message`, `sdk/event`, `sdk/send`, `sdk/rule`, `sdk/permission`, `sdk/permission/caller`, `sdk/permission/request`, `sdk/button`, `sdk/command`, `sdk/command/menu`, `sdk/media`, `sdk/render`
  - Collaboration, scheduling, and HTTP: `sdk/rpc`, `sdk/pubsub`, `sdk/task`, `sdk/web`
  - Storage and conversations: `sdk/sqlitedb`, `sdk/gormdb`, `sdk/kv`, `sdk/conversation`
  - Models and Agent: `sdk/ai`, `sdk/ai/llm`, `sdk/ai/embed`, `sdk/ai/rerank`, `sdk/ai/speech`, `sdk/ai/decide`, `sdk/agent`, `sdk/agent/turn`, `sdk/agent/hook`, `sdk/agent/hook/compact`, `sdk/tool`, `sdk/visible`
  - Platform integration: `sdk/platform`, `sdk/adapter`, `sdk/adapter/format`, `sdk/action`

## Hibernation

When the bot owner enables idle hibernation, plugins that stay unused for a while exit; the framework starts them again for a command, event, service call, HTTP request or due scheduled task. Plugins may hibernate by default (`sleep_capable` in `plugin.yaml` defaults to `true`).

- If the plugin relies on in-memory state or runs background work outside Handlers (its own goroutines, long-lived connections), disable hibernation in `plugin.yaml` to keep it resident:

```yaml title="plugin.yaml"
id: alonabot-plugin-watcher
role: plugin
sleep_capable: false
```

- A plugin that may hibernate must resume after a restart: keep state that matters in the database or key-value storage.
- Due scheduled tasks wake the plugin, so scheduled work does not require staying resident.

## Data

- Store business data in the [managed database](../tutorial/storage.md) for failed-update recovery.
- Keep published migrations unchanged; append migrations for schema changes.
- Access another plugin's data through its [service](../advanced/services.md).
- Declare external database credentials as secrets, and add `prepare_effects: external` to `plugin.yaml` to inform owners that external data needs its own recovery strategy:

```yaml title="plugin.yaml"
id: alonabot-plugin-analytics
role: plugin
prepare_effects: external
```

## Logging

- Use `slog.Info` and other `log/slog` functions in handlers and goroutines they start. See [Logging](../tutorial/messages.md#logging).
- **Reserve standard output for framework communication.** `fmt.Println` and `print` corrupt it.
- Write logs in English.
- Exclude secrets, tokens, full configuration, and connection URLs containing passwords.
- When the plugin's own data is corrupt and it cannot continue, log CRITICAL with `sdk.LevelCritical` so the owner acts immediately:

```go
package component

import (
	"context"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func reportCorruption(ctx context.Context, err error) {
	slog.Log(ctx, sdk.LevelCritical, "component data is corrupt", "error", err)
}
```

## Text

- Store user-facing text in `i18n/`, including a complete `en-US.json`; see [Internationalization](../advanced/i18n.md).
- Write returned `error` messages in English.

## Startup and shutdown

- Use `OnStart` to validate configuration and load data. Close any temporary resources before it returns, since `OnStop` may not run after a failed startup.
- Open connections and files that `OnStop` closes in `OnActivated`.
- Start background goroutines in `OnActivated` and exit when its `ctx` is canceled.
- Return a fresh object from `New` without package-level shared state.

## Calls

- Regular Handlers must return within 30 seconds. For longer work, use [continuations](../tutorial/conversation.md) or [scheduled tasks](../advanced/schedule.md).
- **Avoid automatic retries of side effects.** A timed-out operation may have completed; retrying may duplicate messages or charges.
- Handle unavailable services and models.

## Broadcasts

- Broadcasts can be lost. Use a service when delivery confirmation matters.
- Keep subscription Handlers fast.

## Pure Go

Prefer pure Go for cross-platform packaging. When CGO is required, provide working packages for every declared platform.

## Entry file and internal layout

Name the single root Go file declaring `New()` after `role` in `plugin.yaml`, while keeping a semantic Go package name so embedded hosts can import multiple components without package name collisions:

| `role` | Root entry file | Example root package names |
| --- | --- | --- |
| `plugin` | `plugin.go` | `builtin`, `websearch` |
| `agent` | `agent.go` | `agent` |
| `webui` | `webui.go` | `webui` |
| `adapter` | `adapter.go` | `telegram`, `onebot11`, `qq` |

Keep internal package layouts flat:

- **Single-purpose components do not need `internal/`.** Keep implementation files flat alongside the entry file in the root package and export only the minimal public API.
- **Multi-responsibility or stateful components flatten domain or message-flow packages directly under `internal/`** (such as `internal/store/`, `internal/stats/`, or `internal/inbound/`). Avoid single component-named wrapper directories (such as `internal/admin/`).

## Naming

Public component IDs use a role prefix:

| Role | Prefix |
| --- | --- |
| Plugin | `alonabot-plugin-` |
| Adapter | `alonabot-adapter-` |
| Agent | `alonabot-agent-` |
| WebUI | `alonabot-webui-` |

After the prefix, use lowercase letters and digits with single hyphens between words, no underscores, and at most 64 characters in total, such as `alonabot-plugin-todo-list`. Components used only on your own machine may skip the prefix (the ID only needs to match `^[a-z][a-z0-9_-]{0,63}$`); `alonabot init` warns about it.

## Before publishing

```sh
alonabot check
go test ./...
alonabot test
```

Pass all three checks, then [package and publish](../advanced/publish.md) the platform archives.
