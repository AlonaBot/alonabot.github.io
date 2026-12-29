---
title: Settings
description: Reference for core_config.json.
---

Core settings are stored in `core_config.json` in the data directory, generated on first startup. Most are editable in WebUI; this chapter explains direct file editing.

```json title="core_config.json"
{
  "listen": "127.0.0.1:7650",
  "base_url": "http://127.0.0.1:7650",
  "admins": ["telegram:123456789"],
  "command_prefixes": ["/"],
  "default_locale": "zh-CN",
  "adapters": {
    "telegram": {
      "instances": {
        "main": { "token": "${TELEGRAM_BOT_TOKEN}" }
      }
    }
  }
}
```

Restart Core after manual edits.

## Settings reference

| Key | Default | Meaning |
| --- | --- | --- |
| `listen` | `127.0.0.1:7650` | Listening address and port |
| `base_url` | `http://127.0.0.1:7650` | Public management URL |
| `trusted_proxies` | Empty | Reverse proxy addresses; see [Domain access](#domain-access) |
| `admins` | Empty | Bot administrators; see below |
| `command_prefixes` | `["/"]` | Command prefixes |
| `default_locale` | `en-US` | Default reply language |
| `proxy` | Empty | Proxy for outbound requests |
| `adapters` | Empty | Platform accounts; see below |
| `reply` | See below | Reply behavior |
| `direct_secret_reveal` | `false` | Skip re-entering the management token when viewing secret values in WebUI. When on, anyone signed in to the management interface can read every secret |
| `render.enabled` | `false` | Enable the HTML rendering service; see below |
| `render.endpoint` | Empty | HTTP(S) base URL of the rendering service |
| `render.token` | Empty | Bearer token for the rendering service; supports `${VARIABLE}` |
| `log.message_content` | `true` | Include message text in summaries; `false` shows character counts |
| `log.level` | `info` | Verbosity: `debug`, `info`, `warn`, `error`, `critical` |
| `log.sources` | Empty | Log level for individual components; see [Log levels and files](#log-levels-and-files) |
| `log.format` | `text` | Terminal log format: `text` or `json` |
| `log.file.enabled` | `true` | Write log files |
| `log.file.max_age_days` | `30` | Log retention in days |
| `log.file.max_size` | `100MiB` | Size limit per log file; a new file starts when it is reached |
| `log.file.max_total` | `1GiB` | Size limit for all log files; the oldest are deleted first |
| `log.capture_context` | `true` | Capture Agent execution context bodies; see below |
| `log.capture_response` | `true` | Capture model response and reasoning bodies |
| `log.capture_tools` | `true` | Capture tool arguments, results, delivery text, and previews |
| `log.execution_max_age_days` | `30` | Execution record metadata retention in days |
| `log.body_max_age_days` | `7` | Execution body retention in days |
| `log.preview_max_age_days` | `7` | Media preview retention in days |
| `sleep.mode` | `component_idle` | Let idle plugins exit to save memory; see [Save memory](#save-memory) |
| `sleep.idle_timeout` | `15m` | Idle time before exiting |
| `sleep.plugins` | Empty | Per-plugin setting: `never` to stay running, or a duration such as `1h` |

## Bot administrators

```json
{ "admins": ["telegram:123456789", "onebot11:10001"] }
```

Entries use `platform:user-ID` format. Send `/whoami` to the bot to get your ID.

Administrators can use administrator-only plugin commands. WebUI access uses a separate management token.

## Command prefixes

```json
{ "command_prefixes": ["/", "!"] }
```

This allows both `/help` and `!help`. Use `[""]` to accept `help` without a prefix.

## Platform accounts

```json
{
  "adapters": {
    "telegram": {
      "default_instance": "main",
      "instances": {
        "main":   { "token": "${TG_MAIN_TOKEN}" },
        "backup": { "token": "${TG_BACKUP_TOKEN}" }
      }
    }
  }
}
```

Accounts are grouped by platform under `adapters`. A platform can have several accounts. Names such as `main` and `backup` may contain letters, numbers, `_`, and `-`, and must be unique across platforms.

Account fields depend on the platform; see [Telegram](../platforms/telegram.md) and [OneBot 11](../platforms/onebot11.md).

`default_instance` selects the account for proactive sends without an explicit instance. Omit it when there is only one account.

When several Adapters for the same platform are installed, set `package` to the component that should connect these accounts, for example `"package": "alonabot-adapter-telegram"`. WebUI fills it in when you add an account there.

## Environment variables

Any string value can use `${VARIABLE}` to read from the environment at startup. This is useful for tokens:

```json
{ "token": "${TELEGRAM_BOT_TOKEN}" }
```

An undefined environment variable is treated as an unset field.

## Reply behavior

`mention_sender`, `quote` and `prefix` apply only to the first configured command reply. Regular Agent conversations, event replies and streams still use `forward_threshold` for long messages.

```json
{
  "reply": {
    "mention_sender": false,
    "quote": false,
    "prefix": "",
    "forward_threshold": 0,
    "command_denied": false
  }
}
```

| Key | Meaning |
| --- | --- |
| `mention_sender` | Mention the sender in replies |
| `quote` | Quote the original message |
| `prefix` | Text prepended to the first command reply |
| `forward_threshold` | Reply length that triggers merged forwarding; `0` disables it |
| `command_denied` | Reply with a notice when a command is refused for lack of permission or because it is disabled. This can be noisy in groups |

## Render service

To render HTML, Markdown, or templates to images via `sdk/render`, configure the [htmlrender](https://github.com/AlonaBot/htmlrender) service endpoint and credentials:

```json
{
  "render": {
    "enabled": true,
    "endpoint": "http://127.0.0.1:8999",
    "token": "${RENDER_TOKEN}"
  }
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `false` | Enable rendering; toggling preserves the saved endpoint and token |
| `endpoint` | Empty | HTTP(S) base URL reachable by Core and component processes, without credentials, query, or fragment |
| `token` | Empty | Service bearer token; supports `${VARIABLE}`; leave empty if the service requires no authentication |

You can also edit these settings, inspect restricted rendering capability, and run a test render in WebUI or via the [Admin API](../reference/admin-api.md#render-service). Updates take effect on the next render without restarting Core.

## Log levels and files

```json
{
  "log": {
    "level": "info",
    "sources": { "alonabot-plugin-todo": "debug" },
    "file": { "max_size": "100MiB", "max_total": "1GiB", "max_age_days": 30 }
  }
}
```

- `sources` maps a component ID to any `level` value, `off` (no logs), or `inherit` (follow `level`).
- Sizes use `B`, `KiB`, `MiB`, or `GiB`. `max_size` cannot exceed `max_total`.

## Execution records and tiered retention

Control Agent execution body capture and tiered retention under `log`:

```json
{
  "log": {
    "capture_context": true,
    "capture_response": true,
    "capture_tools": true,
    "execution_max_age_days": 30,
    "body_max_age_days": 7,
    "preview_max_age_days": 7
  }
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `capture_context` | `true` | Capture `body.context` (inputs, history, system prompt, persona, and plugin injections) |
| `capture_response` | `true` | Capture `body.response`, `reasoning`, and full `candidate` |
| `capture_tools` | `true` | Capture `body.arguments`, tool `result`, `delivery`, `confirmed` text, and media `preview` |
| `execution_max_age_days` | `30` | Retention in days for execution record metadata (positive integer) |
| `body_max_age_days` | `7` | Retention in days for execution text bodies (positive integer) |
| `preview_max_age_days` | `7` | Retention in days for media previews (positive integer) |

- Full request snapshots (`body.request`) and error details (`error`) are retained only when all three capture flags are `true`. Machine fields (`status`, `error_code`, `fallback_reason`) and model usage statistics are always recorded.
- When body or preview retention expires, only the content is cleared while execution metadata remains until `execution_max_age_days`.
- Updates through the [Admin API](../reference/admin-api.md#logs-traces-execution-records-and-model-usage) apply capture toggles and retention days immediately. Shortening retention clears expired content at once, and it cannot be recovered. Direct file edits take effect after a restart.

## Clear logs and caches {#storage}

Open **System settings → Logs & cache storage** in WebUI to check disk usage. Back up diagnostics you need to keep, select **Clear** and confirm.

| Item | What gets cleared |
| --- | --- |
| Runtime logs | Daily logs and their index in the trace database |
| Trace and execution database | Completed traces and execution records. Running calls are preserved |
| Build cache | Build caches and installation staging files in the Core data directory. Wait for builds and installs to finish first |

The result shows the space released. For automation, see the [storage API](../reference/admin-api.md#storage).

## Proxy

```json
{ "proxy": "http://127.0.0.1:7890" }
```

Supports `http`, `https`, and `socks5`. Core and all plugins use this proxy for outbound requests.

## Domain access

Management listens locally by default. To expose it through a domain, place an HTTPS reverse proxy such as Nginx or Caddy in front:

```json
{
  "listen": "0.0.0.0:7650",
  "base_url": "https://bot.example.com",
  "trusted_proxies": ["127.0.0.1/32"]
}
```

- Set `base_url` to the address users enter in their browser.
- Set `trusted_proxies` to the reverse proxy addresses.
- When listening beyond localhost, Core requires an HTTPS `base_url` or configured `trusted_proxies` to start. This protects management tokens in transit.

## Save memory

```json
{ "sleep": { "mode": "component_idle", "idle_timeout": "15m" } }
```

With the default `component_idle`, unused plugins exit after an idle period and restart when needed. The first message may take longer. Set `always_on` to keep all plugins running.

Plugins with background tasks stay running. To keep a particular plugin active:

```json
{ "sleep": { "mode": "component_idle", "plugins": { "alonabot-plugin-todo": "never" } } }
```

To inspect or change individual plugin sleep policies at runtime (effective immediately), see [Sleep policy](manage.md#sleep-policy).

## Invalid settings

- Invalid JSON: Core refuses to start and reports the line and column.
- Invalid field value, such as text where a number is expected: the field uses its default and logs the issue. Other settings remain effective.

## Download settings

Configure component and source-build download endpoints at the top level of `core_config.json` (or in WebUI **Settings**):

```json title="core_config.json"
{
  "github_api_base": "https://api-mirror.example",
  "github_download_prefix": "https://proxy.example/",
  "go_download_base": "https://golang.google.cn/dl/",
  "goproxy": "https://goproxy.cn,direct"
}
```

| Key | Default | Purpose |
| --- | --- | --- |
| `github_api_base` | Empty (official API) | GitHub API base URL (trust root for Release archive SHA-256 digests; use only a trusted proxy) |
| `github_download_prefix` | Empty (direct) | Mirror prefix prepended verbatim to the original GitHub asset URL (keep trailing slash if required) |
| `go_download_base` | `https://go.dev/dl/` | HTTPS base URL for downloading the Go toolchain during source builds; must end with `/` |
| `goproxy` | `https://proxy.golang.org,direct` | Go module proxy used during source builds |

Select a branch, tag or commit for a GitHub source install. Core uses Go 1.21 or later on `PATH` and reuses its caches. If no suitable Go is available, Core downloads a toolchain into its data directory.
