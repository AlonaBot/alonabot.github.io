---
title: Admin API reference
description: AlonaBot v0.8.0 Core management HTTP API endpoints, authentication, and request examples.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Core serves management endpoints under `/api/v1` and browser session endpoints under `/api/auth/`. The values of `admin_api_major`, `admin_api_min_major`, and `admin_api_max_major` are all `3`. They only determine WebUI compatibility with Core. All examples assume the default address `http://127.0.0.1:7650`; if you changed `base_url`, replace the URL and ensure the request `Host` matches `base_url`.

## Authentication and error format

Scripts and external clients authenticate with `Authorization: Bearer <admin-token>` and send `Content-Type: application/json` for write requests. Read the persisted token and export it in your shell:

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
alonabot admin token show --data-dir ./data
export ALONABOT_ADMIN_TOKEN="<admin-token>"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
alonabot admin token show --data-dir .\data
$env:ALONABOT_ADMIN_TOKEN = "<admin-token>"
$headers = @{ Authorization = "Bearer $env:ALONABOT_ADMIN_TOKEN" }
```

</TabItem>
</Tabs>

Management errors return JSON `{"code":"FAILED_PRECONDITION","safe_message":"..."}` (authentication failures return plain-text `401`):

| HTTP status | Meaning |
| --- | --- |
| `400` | `INVALID_ARGUMENT` (invalid query parameter or JSON body) |
| `403` | `PERMISSION_DENIED` |
| `404` | `NOT_FOUND` |
| `409` | `ALREADY_EXISTS`, stale config baseline, concurrent lifecycle conflict, expired confirmation (`CONFIRMATION_GONE`), or confirmation required (`{"affected":["..."]}`) |
| `412` | `FAILED_PRECONDITION` |
| `501` | `UNSUPPORTED` |
| `503` | `UNAVAILABLE` |

## Core lifecycle and self-update

Query `GET /api/v1/core/lifecycle` first and inspect `can_restart`, `can_shutdown`, and `can_self_update` before issuing lifecycle calls:

| Endpoint | Request body | Purpose |
| --- | --- | --- |
| `GET /api/v1/core/lifecycle` | None | Inspect runtime environment (`native` / `container` / `managed`) and capability guards |
| `POST /api/v1/core/lifecycle/restart` | Empty or `{}` | Request a graceful restart; returns `202` when accepted |
| `POST /api/v1/core/lifecycle/shutdown` | `{"confirm":true}` | Request a graceful shutdown; returns `202` when accepted |
| `GET /api/v1/core/update/status` | None | Read the current or most recent self-update stage and download progress |
| `POST /api/v1/core/update/apply` | `{}` or `{"target_version":"0.8.0"}` | Download, verify, and atomically replace Core (keeping a `.bak` backup); returns `202` |

:::note Environment constraints
Containers upgrade by pulling a new image and recreating the container with the existing volume, Windows installations replace the release archive on the host, and development builds or development component mode disable self-update. In those environments `can_self_update` is `false` and `update/apply` returns `412`. Concurrent component management tasks reject Core lifecycle requests with `409`.
:::

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# Inspect capabilities
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/core/lifecycle

# Restart Core
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{}' \
  http://127.0.0.1:7650/api/v1/core/lifecycle/restart

# Shut down Core (requires explicit confirm: true)
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"confirm":true}' \
  http://127.0.0.1:7650/api/v1/core/lifecycle/shutdown

# Read update status / start self-update
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/core/update/status

curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"target_version":"0.8.0"}' \
  http://127.0.0.1:7650/api/v1/core/update/apply
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# Inspect capabilities
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/core/lifecycle" -Headers $headers

# Restart Core
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/core/lifecycle/restart" `
  -Headers $headers -ContentType "application/json" -Body '{}'

# Shut down Core (requires explicit confirm: true)
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/core/lifecycle/shutdown" `
  -Headers $headers -ContentType "application/json" -Body '{"confirm":true}'

# Read update status / start self-update
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/core/update/status" -Headers $headers

Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/core/update/apply" `
  -Headers $headers -ContentType "application/json" -Body '{"target_version":"0.8.0"}'
```

</TabItem>
</Tabs>

Sample `GET /api/v1/core/lifecycle` response:

```json
{
  "environment": "managed",
  "executable_path": "/opt/alonabot/alonabot",
  "can_restart": true,
  "can_shutdown": true,
  "can_self_update": true,
  "unavailable_reason": ""
}
```

## Build environment and storage {#storage}

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/core/build-environment` | Read `go_version`, `toolchain_bytes` and `cache_bytes`. `go_source` is `host`, `downloaded` or an empty string when no toolchain is available |
| `GET /api/v1/core/storage` | Read `id`, `bytes`, `clearable` and optional `busy`, `item_count` and `attributes` from each entry in `items` |
| `DELETE /api/v1/core/storage/{id}` | Clear one item and read `id` and `freed_bytes` from the response |

Check `clearable` and `busy` first. See [Logs and caches](../usage/settings.md#storage) for what clearing `logs`, `trace_db` or `build_cache` removes. If cleanup fails partway through, read `result.id` and `result.freed_bytes` from the error response, then check disk usage again.

## Component management

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/packages` | List installed components |
| `POST /api/v1/packages/update` | Send `{"id":"alonabot-plugin-todo"}` to update a component. A source build returns a task ID |
| `GET /api/v1/plugins/{id}/sleep-policy` | Inspect `eligible` and `reason`. Development components running in separate processes report `development` |
| `POST /api/v1/plugins/{id}/wake` | Wake a sleeping component. An already running component returns 200, a disabled one 412 and a missing one 404 |

## Resource telemetry

`GET /api/v1/core/telemetry?window=5m|15m|30m` returns host metadata, normalized CPU %, RSS memory, and uptime for Core and component process trees, plus role aggregates and in-memory ring history (default `30m`; invalid windows return `400`). Partial sampling failures return available readings alongside an `error` field.

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  "http://127.0.0.1:7650/api/v1/core/telemetry?window=15m"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/core/telemetry?window=15m" -Headers $headers
```

</TabItem>
</Tabs>

Sample response (abbreviated):

```json
{
  "sampled_at": "2026-12-21T06:00:00Z",
  "interval_seconds": 5,
  "cpu_scale": "host_percent",
  "host": { "cpu_cores": 4, "memory_total_bytes": 8589934592, "platform": "linux/amd64" },
  "total": { "cpu_percent": 1.8, "rss_bytes": 146800640, "process_count": 4 },
  "core": { "pid": 1024, "started_at": "2026-12-21T00:00:00Z", "uptime_seconds": 21600, "cpu_percent": 0.6, "rss_bytes": 48234496, "goroutines": 42 },
  "by_role": {
    "plugin": { "cpu_percent": 0.4, "rss_bytes": 24117248, "running_count": 1, "total_count": 1 }
  },
  "components": [],
  "history": []
}
```

## Component config apply (4-step optimistic concurrency)

Config Revisions (`active_revision`) are independent of program Generations (`active_generation`). Core hot-applies or restarts the component according to each field's `reload` policy, returns `409` on a stale baseline, and preserves the effective revision on confirmed failures.

1. `GET /api/v1/plugins/{id}/config` to read `active_generation` and `active_revision` (secrets appear as `{"$secret_set":true}`; never submit secret masks back).
2. `PATCH /api/v1/plugins/{id}/config/pending` with `base_generation`, `base_revision`, and an RFC 7396 `patch` (or `PUT` with full `config`). If the response includes `operation`, Core has already started applying the change—check `operation.state`; otherwise continue to step 3.
3. `POST /api/v1/plugins/{id}/config/apply` with the same `base_generation`, `base_revision`, and a unique client-generated `operation_id`.
4. `GET /api/v1/plugins/{id}/config/operations/{operation_id}` to inspect the final result (`state` is `applied`, `failed`, or `unknown`; re-query with the same `operation_id` if the `POST` response was lost).

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 1. Read active config, generation, and revision
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config

# 2. Save pending patch
curl -sS -X PATCH -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"base_generation":"gen_01","base_revision":3,"patch":{"limit":30}}' \
  http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/pending

# 3. Apply pending config (when step 2 did not return operation)
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"operation_id":"op-20261221-01","base_generation":"gen_01","base_revision":3}' \
  http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/apply

# 4. Check operation status
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/operations/op-20261221-01
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 1. Read active config, generation, and revision
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config" -Headers $headers

# 2. Save pending patch
Invoke-RestMethod -Method Patch -Uri "http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/pending" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"base_generation":"gen_01","base_revision":3,"patch":{"limit":30}}'

# 3. Apply pending config (when step 2 did not return operation)
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/apply" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"operation_id":"op-20261221-01","base_generation":"gen_01","base_revision":3}'

# 4. Check operation status
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/plugins/alonabot-plugin-todo/config/operations/op-20261221-01" -Headers $headers
```

</TabItem>
</Tabs>

Sample operation result:

```json
{
  "operation_id": "op-20261221-01",
  "state": "applied",
  "mode": "hot",
  "revision": 4,
  "changed_paths": ["limit"]
}
```

## Read saved secrets {#reveal}

Configuration `GET` requests return `{"$secret_set":true}` for a saved secret. To read one value, send an authenticated `POST` to the corresponding endpoint. Core returns `{"value":"…"}` on success.

Browser requests require the sign-in cookie, an `Origin` matching `base_url`, and the session’s `X-Alonabot-CSRF` header. Scripts use Bearer authentication. Leave the request body empty. There is no need to resubmit the management token.

| Secret | Endpoint |
| --- | --- |
| Component configuration, including Agent providers | `POST /api/v1/secrets/{plugin}/{path}/reveal` |
| Adapter instance configuration | `POST /api/v1/instances/{id}/secrets/{path}/reveal` |
| GitHub token | `POST /api/v1/core/github/token/reveal` |
| Render service token | `POST /api/v1/core/render/token/reveal` |

Join the segments of `{path}` with dots. Each zero-based list index takes one segment. In the [Agent example](../usage/agent.md#example-connect-an-openai-compatible-service), the first API key is at `providers.0.openai.api_keys.0.key`. Escape literal `~` and `.` in keys as `~0` and `~1`, respectively.

For instance settings and the GitHub and render service tokens, Core returns environment references such as `${NAME}` verbatim. Secrets supplied by host code are unavailable through these endpoints.

## Bot accounts

Account IDs are unique across all Adapters, so paths use the account ID directly:

| Endpoint | Request body | Purpose |
| --- | --- | --- |
| `GET /api/v1/instances` | None | List accounts; `state` is `running`, `reconnecting`, `failed`, or `stopped`, and `safe_error` explains a reconnect or failure |
| `POST /api/v1/instances` | See the example below | Create an account under the given Adapter component |
| `GET /api/v1/instances/{id}` | None | Read the configuration with secrets masked |
| `PUT /api/v1/instances/{id}` | `{"config":{...}}` | Save an existing account; omitted secrets stay unchanged, and an unknown account returns `404` |
| `DELETE /api/v1/instances/{id}` | None | Delete the account |
| `POST /api/v1/instances/{id}/start`, `POST /api/v1/instances/{id}/stop` | None | Start or stop the account |

Request body for creating an account:

```json
{
  "package_id": "alonabot-adapter-telegram",
  "instance_id": "main",
  "config": { "token": "123456:ABC" }
}
```

If another component already provides the platform, the response lists the affected accounts. Submitting again with `"confirm": true` switches to the new component **and clears the existing account configurations**.

## Profiles and component presets {#presets}

For example, create `{"name":"office","overrides":{"limit":50}}` for the to-do plugin, then use the returned `id` as `preset_id` in the target Profile’s component binding. Check `profile_ids` before editing a shared preset because changes affect every linked Profile.

| Endpoint | Usage |
| --- | --- |
| `GET /api/v1/profiles` | Each item contains `id`, `name` and `color`. Color can be empty or up to 32 characters |
| `POST /api/v1/profiles` | Send `name` and optionally `color` and `copy_from`. Returns `id` |
| `PATCH /api/v1/profiles/{id}` | Edit name or color |
| `DELETE /api/v1/profiles/{id}` | Delete a non-default Profile |
| `GET /api/v1/profiles/assignments` | List instance and conversation assignments |
| `PUT /api/v1/profiles/assignments/instances/{instance}` | Use the `id` returned when creating the profile in `{"profile":"<id>"}`. Set `profile` to `null` to remove the assignment |
| `PUT /api/v1/profiles/assignments/sessions` | Include `session` with the full SID alongside `profile` |
| `GET /api/v1/profiles/{id}/plugins` | Read `plugin_id`, `enabled` and `preset_id` for each component |
| `PATCH /api/v1/profiles/{id}/plugins/{plugin_id}` | Send `enabled` or `preset_id` or both. An empty `preset_id` selects the default preset |
| `GET /api/v1/presets` | List named presets for all installed components |
| `GET /api/v1/plugins/{plugin_id}/presets` | List component presets with referencing `profile_ids` and `invalid` entries |
| `POST /api/v1/plugins/{plugin_id}/presets` | Send `name` and optionally `copy_from` and `overrides`. Returns `id` and `name` |
| `PATCH /api/v1/plugins/{plugin_id}/presets/{preset_id}` | Edit `name` or `overrides`. `{"overrides":{"limit":null}}` clears a field override |
| `POST /api/v1/plugins/{plugin_id}/presets/{preset_id}/prune` | Remove invalid overrides and read the affected paths from `removed` |
| `DELETE /api/v1/plugins/{plugin_id}/presets/{preset_id}` | Delete a named preset and switch linked Profiles to the default preset |

## Command policies

`GET` / `PUT /api/v1/plugins/{id}/policies` reads or changes a plugin's command policies. Each command returns the permission declared by the component and the one in effect after overrides. `all` requires every child and `any` requires one:

```json
{
  "declared_permission": {"all": {"children": [{"user": "admin"}, {"user": "chat_admin"}]}},
  "effective_permission": {"any": {"children": [{"user": "admin"}, {"user": "chat_admin"}]}}
}
```

A command open to everyone returns `{"anyone":true}`. `overrides` lists overrides by scope. When writing `permissions`, `null` inherits from the parent scope, `[]` allows everyone, and a non-empty list requires any one entry.

## Logs, traces, execution records, and model usage

| Endpoint | Purpose |
| --- | --- |
| `PUT /api/v1/logs/message-content` | Send `{"message_content":false}` to immediately replace message text in log summaries with character counts and media placeholders |
| `GET /api/v1/traces/{id}/spans` | List spans for a 32-hex `trace_id` (supports `parent_span_id`, `span_id`, `limit`, `cursor`) |
| `GET /api/v1/traces/{id}/logs` | List correlated logs (supports `span_id`, `scope=direct\|subtree`, `limit`, `cursor`) |
| `GET /api/v1/traces/{id}/executions` | List Agent execution records for `trace_id` in ascending start-time order |
| `GET` / `PUT /api/v1/logs/execution-settings` | Read or update capture flags and retention days, both effective immediately; `PUT` updates only supplied fields |
| `GET /api/v1/usage` | Aggregate model requests, fallbacks, cooldowns, latency, and token usage from `state.sqlite` (works even with file logging disabled) |

Query parameters for `GET /api/v1/usage`:

- Supply `from` and `to` as Unix milliseconds for the half-open interval `[from, to)`. These two parameters alone return `totals`.
- Use `bucket=hour`, `day` or `month` for `trend`. Set `trend=false` to suppress it.
- `group_by` accepts `model`, `user`, `chat`, `plugin` and `key`. Comma-separated dimensions produce separate lists. For example, `group_by=model,user` returns `groups.model` and `groups.user`.
- **Optional**: `timezone` (IANA name, defaulting to Core's local timezone) and exact filters `instance`, `user`, `chat`, `plugin`, `provider`, `model`.

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# Hide message text in log summaries
curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"message_content":false}' \
  http://127.0.0.1:7650/api/v1/logs/message-content

# Query trace spans, logs, and Agent execution records
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/spans

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/logs

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/executions

# Read and update execution capture and retention settings
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/logs/execution-settings

curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"capture_context":true,"capture_response":true,"capture_tools":true,"execution_max_age_days":30,"body_max_age_days":7,"preview_max_age_days":7}' \
  http://127.0.0.1:7650/api/v1/logs/execution-settings

# Query model usage statistics
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  "http://127.0.0.1:7650/api/v1/usage?from=1766188800000&to=1766275200000&bucket=hour&group_by=model,user&timezone=UTC"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# Hide message text in log summaries
Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v1/logs/message-content" `
  -Headers $headers -ContentType "application/json" -Body '{"message_content":false}'

# Query trace spans, logs, and Agent execution records
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/spans" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/logs" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/traces/0123456789abcdef0123456789abcdef/executions" -Headers $headers

# Read and update execution capture and retention settings
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/logs/execution-settings" -Headers $headers

Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v1/logs/execution-settings" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"capture_context":true,"capture_response":true,"capture_tools":true,"execution_max_age_days":30,"body_max_age_days":7,"preview_max_age_days":7}'

# Query model usage statistics
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/usage?from=1766188800000&to=1766275200000&bucket=hour&group_by=model,user&timezone=UTC" -Headers $headers
```

</TabItem>
</Tabs>

Sample `GET /api/v1/usage` response (abbreviated):

```json
{
  "totals": {
    "requests": 42,
    "succeeded": 41,
    "fallbacks": 1,
    "rate_limited": 0,
    "cooldowns": 0,
    "first_delta_samples": 41,
    "duration_samples": 42,
    "first_delta_ms": 420.5,
    "duration_ms": 1850.2,
    "tokens": { "input": 128000, "output": 16400, "reasoning": 0, "cache_read": 32000, "cache_write": 0 }
  },
  "trend": [{ "from": 1766188800000, "to": 1766192400000, "requests": 7 }],
  "groups": {
    "model": [{ "provider": "example", "model": "example-chat", "requests": 42 }],
    "user": [{ "user_id": "telegram:123456789", "requests": 42 }]
  }
}
```

## Live tasks and tool confirmations

| Endpoint | Request body | Purpose |
| --- | --- | --- |
| `GET /api/v1/execution/tasks` | None | List running Agent tasks and pending Core tool confirmations; when Agent is offline, returns `agent_online: false` while still returning `confirmations` |
| `POST /api/v1/execution/tasks/{run_id}/cancel` | None | Ask the official Agent to cancel `run_id`, recording an audit log and execution event |
| `POST /api/v1/execution/confirmations/{id}` | `{"decision":"allow"}` or `{"decision":"deny"}` | Resolve a pending confirmation; shares a lock with chat buttons and returns `409` (`CONFIRMATION_GONE`) if expired, handled, or voided |

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# List live tasks and pending confirmations
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/execution/tasks

# Cancel an active Agent task
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/execution/tasks/run_01/cancel

# Approve or deny a pending tool confirmation
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"decision":"allow"}' \
  http://127.0.0.1:7650/api/v1/execution/confirmations/confirm_01
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# List live tasks and pending confirmations
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/execution/tasks" -Headers $headers

# Cancel an active Agent task
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/execution/tasks/run_01/cancel" -Headers $headers

# Approve or deny a pending tool confirmation
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/execution/confirmations/confirm_01" `
  -Headers $headers -ContentType "application/json" -Body '{"decision":"allow"}'
```

</TabItem>
</Tabs>

Sample `GET /api/v1/execution/tasks` response:

```json
{
  "agent_online": true,
  "tasks": [
    {
      "run_id": "run_01",
      "trace_id": "0123456789abcdef0123456789abcdef",
      "status": "running",
      "stage": "waiting_confirmation",
      "profile_id": "default",
      "instance_id": "main",
      "chat_id": "main:group:-100123456",
      "user_id": "telegram:123456789",
      "plugin_id": "alonabot-agent-official",
      "target_provider": "example-provider",
      "target_model": "example-chat",
      "model": "example-chat-local",
      "started_at_ms": 1766275200000,
      "updated_at_ms": 1766275201200
    }
  ],
  "confirmations": [
    {
      "id": "confirm_01",
      "trace_id": "0123456789abcdef0123456789abcdef",
      "started_at_ms": 1766275201000,
      "tool_name": "telegram.ban_member",
      "detail": "Ban user 987654 in group -100123456",
      "plugin_id": "alonabot-adapter-telegram",
      "profile_id": "default",
      "instance_id": "main",
      "chat_id": "main:group:-100123456",
      "user_id": "telegram:123456789"
    }
  ]
}
```

## Render service

| Endpoint | Request body | Purpose |
| --- | --- | --- |
| `GET /api/v1/core/render` | None | Read `render` settings; token presence is returned as `{"$secret_set":true}` |
| `PUT /api/v1/core/render` | `{"enabled":true,"endpoint":"...","token":"..."}` | Update settings immediately for the next render; omitted fields keep their values, and `token: null` or `""` clears the token |
| `GET /api/v1/core/render/status` | None | Return `status` (`ready`, `disabled`, `unconfigured`, `restricted_unsupported`, `unavailable`) plus `/healthz` engine details |
| `POST /api/v1/core/render/test` | Empty or `{}` | Run a restricted Chromium sample render with saved settings, returning a base64 PNG preview, dimensions, and duration, or redacted `error_stage` and `error` |

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# Save render service settings
curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"endpoint":"http://127.0.0.1:8999","token":"${RENDER_TOKEN}"}' \
  http://127.0.0.1:7650/api/v1/core/render

# Read settings, inspect health, and run a test render
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/core/render

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v1/core/render/status

curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{}' \
  http://127.0.0.1:7650/api/v1/core/render/test
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# Save render service settings
Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v1/core/render" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"enabled":true,"endpoint":"http://127.0.0.1:8999","token":"${RENDER_TOKEN}"}'

# Read settings, inspect health, and run a test render
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/core/render" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v1/core/render/status" -Headers $headers

Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v1/core/render/test" `
  -Headers $headers -ContentType "application/json" -Body '{}'
```

</TabItem>
</Tabs>

Sample `GET /api/v1/core/render/status` response:

```json
{
  "status": "ready",
  "enabled": true,
  "endpoint": "http://127.0.0.1:8999",
  "configured": true,
  "service": {
    "version": "0.2.0",
    "capabilities": ["restricted"],
    "engines": { "chromium": { "state": "ready", "concurrency": 1 } }
  }
}
```
