---
title: CLI reference
description: All alonabot subcommands, flags, and runnable examples.
---

Run `alonabot --version` for version and build date, and `<subcommand> --help` for full flag details.

## Development

### alonabot init

Create a component project in an empty directory (defaults to the current directory).

```sh
alonabot init my-plugin
alonabot init my-adapter --role adapter --adapter-id demo --module github.com/acme/my-adapter
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--role` | `plugin` | Component role: `plugin`, `adapter`, `agent`, or `webui` |
| `--id` | Directory name | Component ID |
| `--adapter-id` | Component ID | Platform identifier (Adapters only) |
| `--module` | Directory name | Go module path; reuses an existing `go.mod` when inside a module |

A CLI installed from a version tag writes its own version as the SDK dependency and runs `go mod tidy`. A CLI built from an untagged checkout prompts you to choose an SDK version; see [Quick start](../quick-start.md).

### alonabot run

Start Core and compile/hot-reload any supplied component directories (or the current directory if it is a component project). Bare `alonabot` is equivalent.

```sh
# Hot-reload the current project with terminal chat and a custom poll interval
alonabot run . --data-dir ./dev-data --log-level debug --args DEV_RELOAD_POLL=1s

# Run Core headless against a production data directory
alonabot run --data-dir ./data --console=false
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--data-dir` | `data` | Data directory; only one Core may run per directory |
| `--console` | Auto | Terminal chat; opens in a TTY when no accounts are configured (`--console` / `--console=false`) |
| `--reload` | On for dev dirs | Recompile and restart changed components (`--reload=false` to disable) |
| `--listen` | Config value | Listen address override for this run |
| `--log-level` | `info` | Console log level; terminal chat defaults to `warn` and above |
| `--log-format` | `text` | `text` or `json` |
| `--stdio` | Off | Use stdin/stdout transport for all separate-process components |
| `--args` | Empty | Override internal tuning values, e.g. `--args DEV_RELOAD_POLL=1s` |

In terminal chat, type text to message the bot as admin `console:local`, or `#<number>` to click a numbered button on the latest message. Hot reload polls source files, `//go:embed` assets, `go.mod`, `go.sum`, `plugin.yaml`, config schemas, and `i18n/` every 500 ms (skipping the data dir, `vendor`, `testdata`, and `.`/`_` directories), keeping the previous binary running if compilation fails. `role: webui` serves `assets/` directly on browser refresh.

### alonabot check

Validate `plugin.yaml`, config schemas, translations, and Handlers without generating files.

```sh
alonabot check ./my-plugin
```

### alonabot build

Build a component or library-mode app using the CLI matching your SDK version.

```sh
alonabot build .
alonabot build . --goos linux --goarch amd64 --out ./dist
```

| Option | Meaning |
| --- | --- |
| `--out` | Output directory (default: `<project>/bin`) |
| `--goos`, `--goarch` | Target OS and architecture (default: host) |
| `--tags` | Comma-separated Go build tags |

Directories containing `plugin.yaml` generate component entrypoints into `bin/`; otherwise a `main` package importing `embedded` is built as a library-mode app (see [Embedding and standalone operation](../tutorial/embedded.md)).

### alonabot test

Compile the component and run a real offline handshake, preparation, registration, activation, and shutdown inside a fresh temporary data directory, exiting non-zero on failure. Use `go test` for message and lifecycle tests; see [Testing](../tutorial/testing.md).

```sh
alonabot test ./my-plugin
```

### alonabot pack

Build platform release archives; see [Packaging and publishing](../advanced/publish.md).

```sh
alonabot pack . --target linux/amd64 --target darwin/arm64 --out ./dist
```

| Option | Meaning |
| --- | --- |
| `--target` | Target `os/arch` (repeatable; defaults to host) |
| `--out` | Output directory |
| `--tags` | Go build tags |

Archives are named `<component-ID>-<version>-<os>-<arch>.tar.gz`; static-only WebUIs produce `<component-ID>-<version>-any.tar.gz`.

## Management

Run on the host or inside the container running Core. `--data-dir` selects the directory holding `core_config.json` and `admin_token` (default `data`). The CLI sends `base_url` as the `Host` header and connects to `listen` by default; pass a loopback URL to `--admin-url` to override.

### Components

```sh
alonabot list
alonabot install --source AlonaBot/alonabot-webui --yes
alonabot enable alonabot-webui-admin
alonabot pin alonabot-plugin-todo 1.2.0
alonabot update alonabot-plugin-todo --yes
alonabot rollback alonabot-plugin-todo <generation-id> --yes
```

| Command | Action |
| --- | --- |
| `alonabot list` | List installed components |
| `alonabot install <file-or-component-ID>` | Install a local archive or a component from `packages/` beside the binary |
| `alonabot install --source <owner/repo>` | Install from GitHub Releases (supports `--github-api-base`, `--github-download-prefix`) |
| `alonabot enable <ID>`, `disable <ID>` | Enable or disable |
| `alonabot restart <ID>`, `reload <ID>` | Restart process / apply modified configuration |
| `alonabot update <ID>` | Update to the latest release |
| `alonabot rollback <ID> <generation-ID>` | Restore binary, configuration, and managed database |
| `alonabot pin <ID> [version]` | Pin an exact SemVer version; omit version to unpin |
| `alonabot uninstall <ID>` | Uninstall |

Common flags: `--yes` (execute rather than preview affected objects), `--replace` (`install` replacement for Agent/WebUI), `--purge-data` (uninstall and remove data), `--purge` (uninstall and remove data and config).

### Sleep policy

Inspect or update idle sleep policies at runtime (see [Save memory](../usage/settings.md#save-memory)):

```sh
alonabot sleep-policy
alonabot sleep-policy alonabot-plugin-todo
alonabot sleep-policy alonabot-plugin-todo never
alonabot sleep-policy alonabot-plugin-todo 30m
alonabot sleep-policy alonabot-plugin-todo auto
```

| Command | Action |
| --- | --- |
| `alonabot sleep-policy` | Show global sleep settings plus every plugin/Agent policy and runtime state |
| `alonabot sleep-policy <ID>` | Inspect a single component's policy and runtime state |
| `alonabot sleep-policy <ID> never` | Keep the component resident permanently |
| `alonabot sleep-policy <ID> <duration>` | Set a custom idle timeout (for example `30m`) |
| `alonabot sleep-policy <ID> auto` | Clear override and return to automatic admission |

### Bot administrators

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
```

| Command | Action |
| --- | --- |
| `alonabot admin list` | List bot administrators |
| `alonabot admin add <platform:user-ID>` | Add an administrator |
| `alonabot admin remove <platform:user-ID>` | Remove an administrator |

### Platform accounts

```sh
alonabot adapter instance list
alonabot adapter instance create alonabot-adapter-telegram main --config tg.json
alonabot adapter instance stop main
alonabot adapter instance start main
alonabot adapter actions main
alonabot adapter call main get_me --params "{}"
alonabot adapter call get_chat --to "main:group:-100123456" --params-file params.json
```

| Command | Action |
| --- | --- |
| `alonabot adapter instance create <component-ID> <account> [--config file]` | Create an account |
| `alonabot adapter instance start <account>`, `stop <account>`, `delete <account>` | Start, stop, or delete |
| `alonabot adapter instance list` | List accounts and runtime states |
| `alonabot adapter actions <account> [operation]` | Discover live operations and input schemas |
| `alonabot adapter call <account> <operation> [--params JSON \| --params-file file]` | Invoke an account-scoped operation |
| `alonabot adapter call <operation> --to "<SID>" [--params JSON \| --params-file file]` | Invoke a conversation-scoped operation |

### Profiles

See [Profiles](../usage/profiles.md).

```sh
alonabot profile list
alonabot profile create work --from default
alonabot profile rename <ID> office
alonabot profile set <ID> alonabot-plugin-todo limit 50
alonabot profile unset <ID> alonabot-plugin-todo limit
alonabot profile assign <ID> "main:group:-100123456"
alonabot profile unassign "main:group:-100123456"
alonabot profile delete <ID>
```

| Command | Action |
| --- | --- |
| `alonabot profile list` | List profiles and session counts |
| `alonabot profile create <name> [--from ID]` | Create a profile, optionally copying an existing one |
| `alonabot profile rename <ID> <name>` | Rename a profile |
| `alonabot profile delete <ID>` | Delete a profile |
| `alonabot profile assign <ID> <instance-or-SID>` | Assign to an instance or conversation |
| `alonabot profile unassign <instance-or-SID>` | Remove an assignment |
| `alonabot profile set <ID> <plugin-ID> <field> <JSON-value>` | Set a field override |
| `alonabot profile unset <ID> <plugin-ID> <field>` | Remove an override and restore base value |

### Logs

```sh
alonabot logs --follow
alonabot logs --source alonabot-plugin-todo --level warn
alonabot logs --date 2026-11-18 --trace 01234567
alonabot log-level
alonabot log-level alonabot-plugin-todo debug
alonabot log-level global info
```

| Command | Action |
| --- | --- |
| `alonabot logs` | Read recent, historical, or live logs (`--follow`, `--source`, `--level`, `--date YYYY-MM-DD`, `--trace`) |
| `alonabot log-level [ID] [level]` | Inspect or update log levels; use `global` for Core's global level |

## Maintenance

### alonabot admin-token

Manage the persisted token file `<data-dir>/admin_token` (`init` and `reset` require Core to be stopped):

```sh
alonabot admin-token init --data-dir ./data
alonabot admin-token show --data-dir ./data
alonabot admin-token reset --data-dir ./data
```

| Command | Action |
| --- | --- |
| `alonabot admin-token show` | Read the persisted admin token (safe while Core is running) |
| `alonabot admin-token init [--if-missing]` | Generate a token before starting Core |
| `alonabot admin-token reset` | Regenerate token and invalidate previous sessions |

### alonabot diagnose

Export diagnostics (also works when Core is stopped):

```sh
alonabot diagnose --data-dir ./data --since 48h -o diagnose.zip
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--since` | `24h` | Log window to include |
| `--no-logs`, `--no-settings`, `--no-components` | | Exclude the respective section |
| `--no-redact` | | Include plaintext secrets in the archive |

### alonabot tune list

List internal tuning parameters (timeouts and limits) and override them via `alonabot run --args`:

```sh
alonabot tune list
alonabot run --args REQUEST_TIMEOUT=60s
```
