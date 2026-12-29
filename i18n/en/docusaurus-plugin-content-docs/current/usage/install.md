---
title: Installation
description: Install AlonaBot, set up management, and run it as a service.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Before upgrading to AlonaBot `v0.8.0`, read the [v0.8 upgrade guide (Chinese)](https://github.com/AlonaBot/AlonaBot/blob/v0.8.0/docs/upgrading/upgrade-v0.8.md) and review who has access to WebUI. This release removes the direct reveal setting. Even if it was off, anyone signed in can [view saved secrets](webui.md#saved-secrets) without entering the management token again.

For deployment, use **Docker Compose**: WebUI, Agent, Builtin, and WebSearch are preinstalled and enabled on first startup. Configure bot accounts in WebUI, then restart Core to install and enable the official Adapter automatically. For plugin development, start with [Quick start](../quick-start.md).

The platform archives and installation script provide Core. Install other components as needed.

| Method | Suitable for | Includes |
| --- | --- | --- |
| [Docker](#docker) | Existing Docker installation, browser-based management | Core, WebUI, Agent, Builtin, WebSearch |
| [Installation script](#installation-script) | Linux or macOS, system service | Core |
| [Manual](#manual) | Windows or custom process management | Core |

## Docker

Download the [official Compose file](https://github.com/AlonaBot/AlonaBot/blob/main/docker-compose.yml) in a new deployment directory. If you already have a configuration, keep it rather than overwriting it.

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
curl --fail --location -o docker-compose.yml https://raw.githubusercontent.com/AlonaBot/AlonaBot/main/docker-compose.yml
docker compose up -d
docker compose exec alonabot alonabot admin token show --data-dir /data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
curl.exe --fail --location -o docker-compose.yml https://raw.githubusercontent.com/AlonaBot/AlonaBot/main/docker-compose.yml
docker compose up -d
docker compose exec alonabot alonabot admin token show --data-dir /data
```

</TabItem>
</Tabs>

Open `http://127.0.0.1:7650`, copy the displayed token, and confirm you have saved it to sign in. The second command also reads the token.

Compose uses `ghcr.io/alonabot/alonabot:latest`, supports Linux amd64 and arm64, and runs as UID/GID `10001:10001`. Data is stored in a named volume; retain the same volume when replacing the container.

The image starts `/opt/alonabot/alonabot`. Use `alonabot` in custom scripts. The image includes a shell, Python, Node.js, uv, git, curl, ripgrep, jq and sqlite3 for skill scripts and stdio MCP servers. Programs installed by pip, npm and uv under `/data/.local` persist on the data volume.

:::caution Shell access
With `agent/shell` enabled, administrators can ask Agent to run commands in the container and read or write `/data`, including `/data/admin_token`. Disable `agent/shell` under **Profiles → Tools** in WebUI if you do not need shell access.
:::

The port is published only on host `127.0.0.1`. Keep it that way until you have claimed and confirmed the management token locally: before confirmation, anyone who can reach the port can claim the token and gain full management access.

WebUI, Agent, Builtin, and WebSearch are enabled. Configure a Provider and model to use Agent. Telegram and OneBot 11 Adapters install automatically after account configuration and a Core restart.

To supply tokens through environment variables, add `environment` to the Compose service and reference `${VARIABLE}` in settings; see [Settings](settings.md). The image includes CA certificates.

## Installation script

Supports Linux with systemd and the current user's macOS login session, on amd64 and arm64.

```sh
curl --fail --location -o install.sh https://raw.githubusercontent.com/AlonaBot/AlonaBot/main/deploy/install.sh

# Linux
sudo sh install.sh

# macOS
sh install.sh
```

The script downloads the latest stable release by default, verifies the archive, registers a service, and starts it. First startup saves management credentials. Read them with the commands below.

| | Linux | macOS |
| --- | --- | --- |
| Program | `/opt/alonabot/` | `~/Library/Application Support/AlonaBot/` |
| Data | `/var/lib/alonabot` | `~/Library/Application Support/AlonaBot/data` |
| Service | `alonabot.service`, starts at boot | Current user's launchd service, starts at login |

Read credentials with `alonabot admin token show --data-dir <data-directory>`.

With Core running, [install official components](#install-official-components) in another terminal.

**Uninstall**: run `sudo sh install.sh --uninstall` on Linux or `sh install.sh --uninstall` on macOS. The script removes the service and program, retains the data directory, and prints its location.

## Manual

Download the archive for your system and architecture from the [`v0.8.0` release](https://github.com/AlonaBot/AlonaBot/releases/tag/v0.8.0):

| System | Architecture | Format |
| --- | --- | --- |
| Linux | amd64, arm64 | `.tar.gz` |
| macOS | amd64, arm64 | `.tar.gz` |
| Windows | amd64 | `.zip` |

Extract the archive to find `alonabot` (`alonabot.exe` on Windows), `LICENSE`, and `source.json`. Run in that directory:

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
./alonabot run --data-dir ./data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
.\alonabot.exe run --data-dir .\data
```

</TabItem>
</Tabs>

First startup prints the management address and credentials file location. Keep Core running and [install components](#install-official-components) in another terminal. The following chapters assume `alonabot` is on `PATH`; from the extracted directory use `./alonabot`, or `alonabot.exe` on Windows.

For continuous operation, manage the process with your system's service manager.

## Pin a version

- **Docker**: replace the `latest` tag in `docker-compose.yml` with the target version number (without a leading `v`):

```yaml title="docker-compose.yml"
services:
  alonabot:
    image: ghcr.io/alonabot/alonabot:0.8.0
```

- **Installation script**: append `--version <version>` (without a leading `v`):

```sh
# Linux
sudo sh install.sh --version 0.8.0

# macOS
sh install.sh --version 0.8.0
```

- **Manual**: download the target archive from the [release list](https://github.com/AlonaBot/AlonaBot/releases).

## Install official components

Core `v0.8.0` uses component protocol 3. Use the following component versions.

| Component | Official repository | Compatible release |
| --- | --- | --- |
| OneBot 11 | `AlonaBot/alonabot-adapter-onebot11` | `v0.7.0` (protocol 3) |
| Telegram | `AlonaBot/alonabot-adapter-telegram` | `v0.7.1` (protocol 3) |
| QQ | `AlonaBot/alonabot-adapter-qq` | `v0.3.1` (protocol 3) |
| Builtin | `AlonaBot/alonabot-plugin-builtin` | `v0.4.0` (protocol 3) |
| WebSearch | `AlonaBot/alonabot-plugin-websearch` | `v0.3.0` (protocol 3) |
| WebUI | `AlonaBot/alonabot-webui` | `v0.7.1` (protocol 3) |
| Agent | `AlonaBot/alonabot-agent` | `v0.7.0` (protocol 3) |

Official Telegram and OneBot 11 Adapters support installation from account configuration. Add at least one instance under `adapters` in `core_config.json`, then start or restart Core. Core reuses an installed Adapter or downloads, installs, and enables its latest Release from the official repository. The first download requires internet access.

See [Platform connections](../platforms/index.md) for account creation and Adapter setup.

After installing an archive, install and enable WebUI in another terminal:

```sh
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
```

Examples use `alonabot` on PATH and run from the directory where Core was started. Manual installation uses the default `data` directory; for a system service, append its data directory to management commands. Docker Compose enables WebUI automatically.

Install other components from the WebUI store. See [Telegram](../platforms/telegram.md), [OneBot 11](../platforms/onebot11.md), and [Agent](agent.md) for configuration.

## Open management

After installing and enabling WebUI, visit `http://127.0.0.1:7650` and sign in with the management token. On first local access, claim the token and confirm it is saved. Credentials are stored in `admin_token` in the data directory.

For a remote server, forward the port with SSH:

```sh
ssh -N -L 7650:127.0.0.1:7650 user@your-server
```

Then open `http://127.0.0.1:7650` on your computer. See [Settings](settings.md#domain-access) for domain access.

## Reset the management token

Stop Core before regenerating the token. The previous token and active management sessions will expire:

```sh
alonabot admin token reset --data-dir <data-directory>
```

## Next steps

- Connect [Telegram](../platforms/telegram.md) or [OneBot 11](../platforms/onebot11.md).
- [Configure Agent](agent.md) for model-powered conversations.
- [Install plugins and manage the bot](manage.md).
