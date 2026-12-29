---
title: 安装
description: 安装 AlonaBot，配置管理界面并长期运行。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

升级到 AlonaBot `v0.8.0` 前，请阅读 [v0.8 升级指南](https://github.com/AlonaBot/AlonaBot/blob/v0.8.0/docs/upgrading/upgrade-v0.8.md)并核对谁能登录 WebUI。此版本已移除「直接查看密钥」开关。即使此前关闭了该选项，升级后任何已登录的人都可以[查看已保存的密钥](webui.md#saved-secrets)，无需再次输入管理令牌。

想直接部署机器人，建议使用 **Docker Compose**：首次启动预装并启用 WebUI、Agent、Builtin 与 WebSearch，打开管理界面后配置机器人账号，重启 Core 即可自动安装并启用对应的官方 Adapter。想开发插件，可以从[快速上手](../quick-start.md)开始。

平台归档和安装脚本提供 Core，其他组件按需安装。

| 方式 | 适合 | 包含内容 |
| --- | --- | --- |
| [Docker](#docker) | 已有 Docker，希望直接使用管理界面 | Core、WebUI、Agent、Builtin、WebSearch |
| [安装脚本](#安装脚本) | Linux、macOS，注册为系统服务 | Core |
| [手动](#手动) | Windows，或自行管理进程 | Core |

## Docker

在新的部署目录下载[官方 Compose 文件](https://github.com/AlonaBot/AlonaBot/blob/main/docker-compose.yml)。如果已有配置，请保留它，不要直接覆盖。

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

打开 `http://127.0.0.1:7650`，复制界面显示的 token 并确认保存，即可登录。第二条命令也可读取 token。

Compose 使用 `ghcr.io/alonabot/alonabot:latest`，支持 Linux amd64 和 arm64，以 UID/GID `10001:10001` 运行。数据保存在命名卷中；更新容器时保留同一个卷。

镜像入口为 `/opt/alonabot/alonabot`，自定义脚本可直接运行 `alonabot`。镜像内提供 Shell、Python、Node.js、uv、git、curl、ripgrep、jq 和 sqlite3，供技能脚本和 stdio MCP 使用。pip、npm 和 uv 安装到 `/data/.local` 的程序随数据卷保留。

:::caution Shell 权限
启用 `agent/shell` 后，管理员可以让 Agent 在容器中执行命令，读写 `/data`，包括管理凭据 `/data/admin_token`。无需此能力时，在 WebUI 的**配置文件 → 工具**中禁用 `agent/shell`。
:::

端口只发布到本机 `127.0.0.1`。在本机领取并确认管理 token 之前，不要改成 `0.0.0.0` 或其他对外地址：确认前，能访问这个端口的人都能领取 token 并取得完整管理权限。

WebUI、Agent、Builtin 与 WebSearch 已启用，使用 Agent 前先配置 Provider 和模型。Telegram、OneBot 11 Adapter 会在配置账号并重启 Core 后自动安装。

给机器人传入 token 等环境变量时，在 Compose 服务中添加 `environment`，再在设置里用 `${变量名}` 引用，见[设置](settings.md)。镜像包含 CA 证书。

## 安装脚本

支持使用 systemd 的 Linux 和当前用户登录会话中的 macOS，两者均提供 amd64 与 arm64。

```sh
curl --fail --location -o install.sh https://raw.githubusercontent.com/AlonaBot/AlonaBot/main/deploy/install.sh

# Linux
sudo sh install.sh

# macOS
sh install.sh
```

脚本默认下载最新正式版，校验安装包完整性、注册服务并启动。首次启动会保存管理凭据。按下表命令读取。

| | Linux | macOS |
| --- | --- | --- |
| 程序位置 | `/opt/alonabot/` | `~/Library/Application Support/AlonaBot/` |
| 数据位置 | `/var/lib/alonabot` | `~/Library/Application Support/AlonaBot/data` |
| 服务 | `alonabot.service`，开机启动 | 当前用户的 launchd 服务，登录后启动 |

凭据可通过 `alonabot admin token show --data-dir <数据目录>` 读取。

Core 启动后，在另一终端[安装官方组件](#安装官方组件)。

**卸载**：Linux 使用 `sudo sh install.sh --uninstall`，macOS 使用 `sh install.sh --uninstall`。脚本删除服务和程序，保留数据目录，并输出其位置。

## 手动

从 [`v0.8.0` Release](https://github.com/AlonaBot/AlonaBot/releases/tag/v0.8.0) 下载对应系统和架构的归档：

| 系统 | 架构 | 格式 |
| --- | --- | --- |
| Linux | amd64、arm64 | `.tar.gz` |
| macOS | amd64、arm64 | `.tar.gz` |
| Windows | amd64 | `.zip` |

解压后可见 `alonabot`（Windows 为 `alonabot.exe`）、`LICENSE` 和 `source.json`。在解压目录运行：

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

首次启动后，终端显示管理地址和凭据文件位置。保持 Core 运行，在另一终端[安装所需组件](#安装官方组件)。后文假定 `alonabot` 已加入 `PATH`；在解压目录中执行时使用 `./alonabot`，Windows 使用 `alonabot.exe`。

要长期运行，可以用系统的服务管理工具管理进程。

## 固定版本

- **Docker**：将 `docker-compose.yml` 中的镜像标签 `latest` 改为不带 `v` 的版本号：

```yaml title="docker-compose.yml"
services:
  alonabot:
    image: ghcr.io/alonabot/alonabot:0.8.0
```

- **安装脚本**：在安装命令后加 `--version <版本号>`（不带 `v`）：

```sh
# Linux
sudo sh install.sh --version 0.8.0

# macOS
sh install.sh --version 0.8.0
```

- **手动**：从[发行列表](https://github.com/AlonaBot/AlonaBot/releases)下载指定版本的归档。

## 安装官方组件

Core `v0.8.0` 使用组件协议 3。下表列出配套版本。

| 组件 | 官方仓库 | 配套版本 |
| --- | --- | --- |
| OneBot 11 | `AlonaBot/alonabot-adapter-onebot11` | `v0.7.0`（协议 3） |
| Telegram | `AlonaBot/alonabot-adapter-telegram` | `v0.7.1`（协议 3） |
| QQ | `AlonaBot/alonabot-adapter-qq` | `v0.3.1`（协议 3） |
| Builtin | `AlonaBot/alonabot-plugin-builtin` | `v0.4.0`（协议 3） |
| WebSearch | `AlonaBot/alonabot-plugin-websearch` | `v0.3.0`（协议 3） |
| WebUI | `AlonaBot/alonabot-webui` | `v0.7.1`（协议 3） |
| Agent | `AlonaBot/alonabot-agent` | `v0.7.0`（协议 3） |

官方 Telegram 和 OneBot 11 Adapter 支持按账号配置自动安装：在 `core_config.json` 的 `adapters` 中添加至少一个实例，启动或重启 Core，Core 会复用已安装的 Adapter；尚未安装时，从对应官方仓库的最新 Release 下载、安装并启用。首次下载需要联网。

平台账号的创建与 Adapter 安装步骤见[平台接入](../platforms/index.md)。

归档安装后，在另一个终端安装并启用 WebUI：

```sh
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
```

命令示例使用已加入 PATH 的 `alonabot`，并在启动 Core 的目录执行。手动安装使用默认 `data`；系统服务的管理命令追加该服务的数据目录。Docker Compose 已启用 WebUI，直接打开管理界面。

其他组件在 WebUI 商店安装。平台配置见 [Telegram](../platforms/telegram.md) 与 [OneBot 11](../platforms/onebot11.md)，AI 配置见 [Agent](agent.md)。

## 打开管理界面

安装并启用 WebUI 后，访问 `http://127.0.0.1:7650`，用管理 token 登录。本机首次打开时可直接领取 token，保存后确认登录；凭据保存在数据目录的 `admin_token` 中。

远程部署时可以用 SSH 转发端口：

```sh
ssh -N -L 7650:127.0.0.1:7650 user@your-server
```

然后在自己电脑上打开 `http://127.0.0.1:7650`。通过域名访问的设置见[设置](settings.md#通过域名访问)。

## 忘了管理 token

停止 Core 后重新生成，旧 token 和现有管理会话随之失效：

```sh
alonabot admin token reset --data-dir <数据目录>
```

## 接下来

- [接入 Telegram](../platforms/telegram.md) 或 [OneBot 11](../platforms/onebot11.md)。
- [配置 Agent](agent.md)，让机器人使用大模型。
- [安装插件和日常管理](manage.md)。
