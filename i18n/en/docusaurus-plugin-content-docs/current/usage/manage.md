---
title: Plugins and daily management
description: Use the CLI to install, update, and roll back components, manage accounts, sleep policies, logs, backups, and diagnostics.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Every task on this page is also available in WebUI. Use these CLI workflows on headless servers and in automation scripts.

## Preparation

Management commands connect to the running Core and read `core_config.json` and `admin_token` from `./data` by default. Pass `--data-dir <path>` for another data directory, or `--admin-url http://127.0.0.1:7650` to specify a loopback connection URL explicitly.

```sh
alonabot plugin list --data-dir /var/lib/alonabot
```

## Components

```sh
# Install from GitHub Releases
alonabot plugin install --source yourname/alonabot-plugin-todo --yes

# Install a local platform archive
alonabot plugin install ./alonabot-plugin-todo-1.0.0-linux-amd64.tar.gz --yes

# List installed components
alonabot plugin list

# Disable, enable, restart, and reload config
alonabot plugin disable alonabot-plugin-todo --yes
alonabot plugin enable alonabot-plugin-todo
alonabot plugin restart alonabot-plugin-todo
alonabot plugin reload alonabot-plugin-todo

# Pin a version / update to the latest release
alonabot plugin pin alonabot-plugin-todo 1.0.0
alonabot plugin update alonabot-plugin-todo --yes

# Roll back to a retained generation (restores binary, config, and managed DB)
alonabot plugin rollback alonabot-plugin-todo <generation-id> --yes

# Uninstall (keep data / delete data / delete data and config)
alonabot plugin uninstall alonabot-plugin-todo --yes
alonabot plugin uninstall alonabot-plugin-todo --purge-data --yes
alonabot plugin uninstall alonabot-plugin-todo --purge --yes
```

Run without `--yes` first to preview affected resources, then re-run with `--yes` to confirm. Rollback discards data written after the target generation; find retained generation IDs on the component details page in WebUI.

:::caution Install trusted components only
Components run as ordinary processes with Core's system permissions and can access anything Core can read or write on the host.
:::

For hot-reloading a plugin against a third-party Adapter or debugging Adapter source code locally, see [Third-party Adapter development](../platforms/development.md).

### Install and update from chat

With the Builtin plugin enabled, a bot administrator can send:

```text
/plugin install yourname/alonabot-plugin-todo
/plugin update todo
```

`update` accepts a component name or ID. Builtin cannot update itself with this command; use WebUI or the CLI instead. Administrators can also ask Agent to install or update a component, but Agent and Builtin must be updated in WebUI or with the CLI.

Chat updates use the latest GitHub Release from the component’s repository. An up-to-date component keeps running. Core declines the update if the release is older, the target is handling this call, or dependent components would be affected. See the [component management example](../advanced/packages.md).

## Bot administrators

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
```

## Platform accounts

```sh
# Add an account: adapter component ID, instance name, JSON config file
alonabot adapter instance create alonabot-adapter-telegram main --config tg.json

alonabot adapter instance list
alonabot adapter instance stop main
alonabot adapter instance start main
alonabot adapter instance delete main
```

`tg.json` holds the instance settings object, such as `{"token": "..."}`.

## Sleep policy {#sleep-policy}

With the default `sleep.mode` of `component_idle`, inspect or adjust individual plugin/Agent sleep policies at runtime with immediate effect (see [Save memory](settings.md#save-memory)):

```sh
# Inspect global settings and every component's policy and runtime state
alonabot plugin sleep

# Inspect one component
alonabot plugin sleep alonabot-plugin-todo

# Set never sleep, a custom idle duration, or automatic admission
alonabot plugin sleep alonabot-plugin-todo never
alonabot plugin sleep alonabot-plugin-todo 30m
alonabot plugin sleep alonabot-plugin-todo auto
```

## Logs

```sh
# Recent logs
alonabot logs

# Stream new logs
alonabot logs --follow

# Filter by component and minimum severity
alonabot logs --source alonabot-plugin-todo --level error

# Historical logs for a date
alonabot logs --date 2026-11-18

# Filter by call trace ID
alonabot logs --trace 0123456789abcdef0123456789abcdef
```

Log files live under `logs/` in the data directory. Adjust log levels at runtime:

```sh
alonabot logs level
alonabot logs level alonabot-plugin-todo debug
alonabot logs level global info
```

To query trace spans, correlated logs, and Agent execution records by trace ID, see [Admin API reference](../reference/admin-api.md#logs-traces-execution-records-and-model-usage).

## Backup and restore

Stop Core before backing up, then copy the **entire data directory** (copying `state.sqlite` alone omits plugin databases and configs). To restore, stop Core, replace the data directory with the backup, and start Core again; data written after the backup is lost.

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 1. Stop Core (use the command for your deployment)
# Docker:  docker compose down
# Linux:   sudo systemctl stop alonabot.service
# macOS:   launchctl bootout gui/$(id -u)/io.github.alonabot

# 2. Back up the full data directory
cp -a ./data ./data-backup-20261221

# 3. Restore (with Core stopped)
rm -rf ./data
cp -a ./data-backup-20261221 ./data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 1. Stop Core (for example, docker compose down)

# 2. Back up the full data directory
Copy-Item -Recurse -Force .\data .\data-backup-20261221

# 3. Restore (with Core stopped)
Remove-Item -Recurse -Force .\data
Copy-Item -Recurse -Force .\data-backup-20261221 .\data
```

</TabItem>
</Tabs>

External databases and files outside the data directory are not included; back them up according to each plugin's documentation.

## Diagnostics

Export recent logs, settings, and component metadata (also works while Core is stopped):

```sh
alonabot diagnose --data-dir ./data -o diagnose.zip
```

Secrets and tokens are redacted automatically, though logs may still contain chat content—review before sharing. See [CLI reference](../reference/cli.md) for all subcommands and options.

## Admin API

For scripting Core lifecycle/self-updates, resource telemetry, 4-step optimistic component config apply, traces and model usage, live tasks and tool confirmations, or render service checks, see [Admin API reference](../reference/admin-api.md).
