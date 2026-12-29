---
title: CLI reference
description: All alonabot subcommands, flags, and runnable examples.
---

Run `alonabot --version` for version and build date, and `<subcommand> --help` for full flag details. `alonabot --help` organizes commands into three groups: **Core Commands** (unscoped commands reserved for Core), **Management Commands** (`plugin`/`component`, `adapter`, `profile`), and **Development Commands** (top-level scaffolding verbs).

## Core commands

### alonabot run

Start Core and compile/hot-reload any supplied component directories (or the current directory if it is a component project). Running bare `alonabot` without a subcommand displays help.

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

In an interactive TTY, terminal chat shows a compact startup summary (listen address, active component count, and stderr log level), renders rich-text entities, multi-row buttons, media cards, and quote previews, and honors `NO_COLOR`; non-TTY pipes keep plain output. Type text to message the bot as admin `console:local`, or `#<number>` to click a numbered button on the latest message. Hot reload polls source files, `//go:embed` assets, `go.mod`, `go.sum`, `plugin.yaml`, config schemas, and `i18n/` every 500 ms (skipping the data dir, `vendor`, `testdata`, and `.`/`_` directories), keeping the previous binary running if compilation fails. `role: webui` serves `assets/` directly on browser refresh.

### Core lifecycle and self-update

Run on the host or inside the container running Core. `--data-dir` selects the directory holding `core_config.json` and `admin_token` (default `data`). The CLI sends `base_url` as the `Host` header and connects to `listen` by default; pass a loopback URL to `--admin-url` to override.

```sh
alonabot status
alonabot update --wait
alonabot update 0.8.0 --wait
alonabot update --status
alonabot restart
alonabot shutdown --yes
```

| Command | Action |
| --- | --- |
| `alonabot status` | Show Core version, environment, and lifecycle capabilities (restart, shutdown, self-update) |
| `alonabot update [version]` | Trigger an online Core self-update; `--status` inspects progress without updating, `--wait` polls until restart handoff or failure |
| `alonabot restart` | Gracefully restart the running Core process |
| `alonabot shutdown --yes` | Gracefully shut down the running Core process (`--yes` required) |

### Logs

```sh
alonabot logs --follow
alonabot logs --source alonabot-plugin-todo --level warn
alonabot logs --date 2026-11-18 --trace 01234567
alonabot logs level
alonabot logs level alonabot-plugin-todo debug
alonabot logs level global info
```

| Command | Action |
| --- | --- |
| `alonabot logs` | Read recent, historical, or live logs (`--follow`, `--source`, `--level`, `--date YYYY-MM-DD`, `--trace`) |
| `alonabot logs level [ID] [level]` | Inspect or update log levels; use `global` for Core's global level |

### Administrators and tokens

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
alonabot admin token init --data-dir ./data
alonabot admin token show --data-dir ./data
alonabot admin token reset --data-dir ./data
```

| Command | Action |
| --- | --- |
| `alonabot admin list` | List bot administrators |
| `alonabot admin add <platform:user-ID>` | Add an administrator |
| `alonabot admin remove <platform:user-ID>` | Remove an administrator |
| `alonabot admin token show` | Read the persisted admin token (safe while Core is running) |
| `alonabot admin token init [--if-missing]` | Generate a token before starting Core (Core must be stopped) |
| `alonabot admin token reset` | Regenerate token and invalidate previous sessions (Core must be stopped) |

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

## Management commands

Management commands connect to the local running Core and accept `--data-dir` and `--admin-url`.

### Components (`plugin` / `component`)

`alonabot plugin` manages installed plugins, Adapters, Agents, and WebUI packages; **`alonabot component` is an equal alias**.

```sh
alonabot plugin list
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
alonabot plugin pin alonabot-plugin-todo 1.2.0
alonabot plugin update alonabot-plugin-todo --yes
alonabot plugin rollback alonabot-plugin-todo <generation-id> --yes
```

| Command | Action |
| --- | --- |
| `alonabot plugin list` | List installed components |
| `alonabot plugin install <file-or-component-ID>` | Install a local archive or a component from `packages/` beside the binary |
| `alonabot plugin install --source <owner/repo>` | Install from GitHub Releases (supports `--github-api-base`, `--github-download-prefix`) |
| `alonabot plugin enable <ID>`, `disable <ID>` | Enable or disable |
| `alonabot plugin restart <ID>`, `reload <ID>` | Restart process / apply modified configuration |
| `alonabot plugin update <ID>` | Update to the latest release |
| `alonabot plugin rollback <ID> <generation-ID>` | Restore binary, configuration, and managed database |
| `alonabot plugin pin <ID> [version]` | Pin an exact SemVer version; omit version to unpin |
| `alonabot plugin uninstall <ID>` | Uninstall |

Common flags: `--yes` (execute rather than preview affected objects), `--replace` (`install` replacement for Agent/WebUI), `--purge-data` (uninstall and remove data), `--purge` (uninstall and remove data and config).

#### Sleep policy

Inspect or update idle sleep policies at runtime (see [Save memory](../usage/settings.md#save-memory)):

```sh
alonabot plugin sleep
alonabot plugin sleep alonabot-plugin-todo
alonabot plugin sleep alonabot-plugin-todo never
alonabot plugin sleep alonabot-plugin-todo 30m
alonabot plugin sleep alonabot-plugin-todo auto
```

| Command | Action |
| --- | --- |
| `alonabot plugin sleep` | Show global sleep settings plus every plugin/Agent policy and runtime state |
| `alonabot plugin sleep <ID>` | Inspect a single component's policy and runtime state |
| `alonabot plugin sleep <ID> never` | Keep the component resident permanently |
| `alonabot plugin sleep <ID> <duration>` | Set a custom idle timeout (for example `30m`) |
| `alonabot plugin sleep <ID> auto` | Clear override and return to automatic admission |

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
| `alonabot profile list` | List Profile IDs, names and colors |
| `alonabot profile create <name> [--from ID]` | Create a profile, optionally copying an existing one |
| `alonabot profile rename <ID> <name>` | Rename a profile |
| `alonabot profile delete <ID>` | Delete a profile |
| `alonabot profile assign <ID> <instance-or-SID>` | Assign to an instance or conversation |
| `alonabot profile unassign <instance-or-SID>` | Remove an assignment |
| `alonabot profile set <ID> <plugin-ID> <field> <JSON-value>` | Set a field override |
| `alonabot profile unset <ID> <plugin-ID> <field>` | Remove an override and restore base value |

For a non-`default` Profile, `set` and `unset` edit the linked [preset](../usage/profiles.md#presets) for all Profiles sharing it. For `default`, these commands stage changes in the component’s pending configuration. Run `alonabot plugin reload <ID>` to apply them.

## Development commands

### alonabot init

Create a component project in an empty directory (defaults to the current directory).

```sh
alonabot init my-plugin
alonabot init my-agent --role agent
alonabot init my-adapter --role adapter --adapter-id demo --module github.com/acme/my-adapter
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--role` | `plugin` | Component role: `plugin`, `adapter`, `agent`, or `webui` |
| `--id` | Directory name | Component ID |
| `--adapter-id` | Component ID | Platform identifier (Adapters only) |
| `--module` | Directory name | Go module path; reuses an existing `go.mod` when inside a module |

`--role agent` generates the Agent entry point in `agent.go`.

A CLI installed from a version tag writes its own version as the SDK dependency and runs `go mod tidy`. A CLI built from an untagged checkout prompts you to choose an SDK version; see [Quick start](../quick-start.md).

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
