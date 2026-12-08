---
title: CLI reference
description: alonabot subcommands and options.
---

Use `alonabot --version` for version and build date, and `<subcommand> --help` for options.

## Development

### alonabot init

```sh
alonabot init [directory]
```

Create a component project in an empty directory; defaults to the current directory.

| Option | Default | Meaning |
| --- | --- | --- |
| `--role` | `plugin` | `plugin`, `adapter`, `agent`, or `webui` |
| `--id` | Directory name | Component ID |
| `--adapter-id` | Component ID | Adapter platform identifier |
| `--module` | Directory name | Go module path; reuses an existing module |

Inside an existing Go module, the CLI reuses its `go.mod`. When creating a new module, a CLI installed from a tag writes its own version as the SDK requirement and runs `go mod tidy`. A CLI built from an untagged checkout leaves SDK version selection to you. See [Quick start](../quick-start.md) for the tagged installation.

### alonabot run

```sh
alonabot run [directories...]
```

Start Core and compile and run supplied component directories. With no arguments, run the current component project if present. `alonabot` without a subcommand is equivalent.

| Option | Default | Meaning |
| --- | --- | --- |
| `--data-dir` | `data` | Data directory; one Core per directory |
| `--console` | Automatic | Terminal chat opens in a terminal when no platform accounts exist. Force with `--console`, disable with `--console=false` |
| `--reload` | Enabled for development directories | Recompile and restart changed components; disable with `--reload=false` |
| `--listen` | Configuration value | Listen address for this run |
| `--log-level` | `info` | Console log level; terminal chat defaults to `warn` and above |
| `--log-format` | `text` | `text` or `json` |
| `--stdio` | Disabled | Use stdin/stdout for development component communication |

In terminal chat:

| Input | Result |
| --- | --- |
| Text | Send a private message as bot administrator `console:local` |
| `#number` | Click the numbered button on the latest message |

During development runs:

- Reload checks every 500 milliseconds for changes in source, `//go:embed` assets, `go.mod`, `go.sum`, `plugin.yaml`, configuration Schemas and `i18n/`, skipping the data directory, `vendor`, `testdata` and directories starting with `.` or `_`. Change the interval with `--args DEV_RELOAD_POLL=1s`.
- A failed build keeps the old version running; changing only a component's `config.json` restarts just that component, and changing one platform account's settings restarts just that account.
- Component configuration lives in `plugins/<component ID>/config.json` under the data directory, and the database is `dev.sqlite` beside it; both persist across restarts.
- A `role: webui` project serves its `assets` directory directly, so changes appear on browser refresh without rebuilding.
- `--stdio` applies to every separate-process component in this run, including installed ones.

### alonabot check

```sh
alonabot check [directory]
```

Validate metadata, configuration declarations, translations, and Handlers without generating files.

### alonabot build

```sh
alonabot build [directory]
```

Use the CLI that matches the project's SDK.

- With `plugin.yaml` in the target directory, the CLI generates the component entry point and resources, then builds into the project's `bin/` directory.
- Otherwise, it identifies a `main` package that directly imports `embedded` as a library-mode app, scans dependencies containing `plugin.yaml`, and writes `bin/<directory-name>`. Ordinary `go build` also works. See [Embedding and standalone operation](../tutorial/embedded.md).

| Option | Meaning |
| --- | --- |
| `--out` | Output directory |
| `--goos`, `--goarch` | Target system and architecture; defaults to host |
| `--tags` | Comma-separated Go build tags |

### alonabot test

```sh
alonabot test [directory]
```

Compile and run offline preparation checks. Use `go test` for message and lifecycle validation; see [Testing](../tutorial/testing.md).

It performs a real handshake, preparation, registration, activation and stop in a fresh temporary data directory and reports registered commands; any failed step exits non-zero.

### alonabot pack

```sh
alonabot pack [directory]
```

Produce platform archives; see [Packaging and publishing](../advanced/publish.md).

| Option | Meaning |
| --- | --- |
| `--target` | Target such as `linux/amd64`; repeatable; defaults to host |
| `--out` | Output directory |
| `--tags` | Go build tags |

Archives are named `<component ID>-<version>-<os>-<arch>.tar.gz`; a static-only WebUI produces one `<component ID>-<version>-any.tar.gz`.

## Management

Run these commands on the host or in the container running Core. Use `--data-dir` to select the directory containing `core_config.json` and `admin_token`. The CLI uses the saved `base_url` for the request Host and connects to the saved `listen` address by default. To set a connection address explicitly, pass a loopback URL to `--admin-url`. For embedded use, see [Enable WebUI](../tutorial/embedded.md#enable-webui).

### Components

| Command | Action |
| --- | --- |
| `alonabot list` | List installed components |
| `alonabot install <file-or-component-ID>` | Install a local archive or component from `packages/` beside the executable |
| `alonabot install --source <owner/repo>` | Install from GitHub Releases |
| `alonabot enable <ID>`, `disable <ID>` | Enable or disable |
| `alonabot restart <ID>` | Restart |
| `alonabot reload <ID>` | Apply changed configuration |
| `alonabot update <ID>` | Update to latest |
| `alonabot rollback <ID> <generation-ID>` | Restore executable, configuration, and database |
| `alonabot pin <ID> <version>` | Pin version for subsequent updates |
| `alonabot uninstall <ID>` | Uninstall |

| Option | Commands | Meaning |
| --- | --- | --- |
| `--yes` | `install`, `disable`, `uninstall`, `update`, `rollback` | Execute; otherwise preview affected resources |
| `--replace` | `install` | Replace the installed Agent or WebUI |
| `--purge-data` | `uninstall` | Delete data too |
| `--purge` | `uninstall` | Delete data and configuration |

### Bot administrators

| Command | Action |
| --- | --- |
| `alonabot admin list` | List |
| `alonabot admin add <platform:user-ID>` | Add |
| `alonabot admin remove <platform:user-ID>` | Remove |

### Platform accounts

| Command | Action |
| --- | --- |
| `alonabot adapter instance create <component-ID> <account> [--config file]` | Add account |
| `alonabot adapter instance start <account>`, `stop <account>` | Start or stop |
| `alonabot adapter instance delete <account>` | Delete |
| `alonabot adapter instance list` | List accounts and status |
| `alonabot adapter actions <account> [operation]` | Query live operations and input schemas |
| `alonabot adapter call <account> <operation> --params '{}'` | Call an account operation |
| `alonabot adapter call <operation> --to <SID> --params '{}'` | Call a chat operation |

### Profiles

See [Session-specific configuration](../advanced/profiles.md).

| Command | Action |
| --- | --- |
| `alonabot profile list` | List |
| `alonabot profile create <name> [--from ID]` | Create, optionally copying an existing profile |
| `alonabot profile rename <ID> <name>` | Rename |
| `alonabot profile delete <ID>` | Delete |
| `alonabot profile assign <ID> <instance-or-SID>` | Assign a profile to an account or session |
| `alonabot profile unassign <instance-or-SID>` | Remove an assignment |
| `alonabot profile set <ID> <plugin-ID> <field> <JSON-value>` | Set override |
| `alonabot profile unset <ID> <plugin-ID> <field>` | Restore base value |

### Logs

| Command | Action |
| --- | --- |
| `alonabot logs` | Show recent logs |
| `alonabot log-level` | List component log levels |
| `alonabot log-level <ID> <level>` | Set level; `global` selects the global level |

`logs` options:

| Option | Meaning |
| --- | --- |
| `--follow` | Follow new entries |
| `--source` | Filter by component |
| `--level` | Include this severity and above |
| `--date` | Select a date, such as `2026-11-18` |
| `--trace` | Filter by call trace |

## Maintenance

### alonabot admin-token

| Command | Action |
| --- | --- |
| `alonabot admin-token show` | Read persisted token |
| `alonabot admin-token init` | Generate before starting Core |
| `alonabot admin-token reset` | Regenerate and invalidate the old token; stop Core first |

All require `--data-dir`.

### alonabot diagnose

```sh
alonabot diagnose --data-dir <data-directory> -o diagnose.zip
```

Export diagnostics.

| Option | Default | Meaning |
| --- | --- | --- |
| `--since` | `24h` | Log time range |
| `--no-logs`, `--no-settings`, `--no-components` | | Exclude the corresponding content |
| `--no-redact` | | Include plaintext secrets |

### alonabot tune list

List internal tuning values, including deadlines and limits. Change them with `--args` when needed:

```sh
alonabot run --args REQUEST_TIMEOUT=60s
```
