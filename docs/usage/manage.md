---
title: 安装插件与日常管理
description: 使用 CLI 安装、更新、回退组件，管理账号、休眠策略、日志、备份与诊断包。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

这些日常运维操作既可在 WebUI 中完成，也可以通过本页介绍的 CLI 命令在无浏览器服务器或脚本中执行。

## 准备

管理命令默认连接正在运行的 Core，并从当前目录的 `data/` 读取 `core_config.json` 与 `admin_token`。数据目录不在默认位置时，加 `--data-dir <数据目录>`；需显式指定本机回环连接地址时，加 `--admin-url http://127.0.0.1:7650`。

```sh
alonabot plugin list --data-dir /var/lib/alonabot
```

## 组件

```sh
# 从 GitHub Release 安装
alonabot plugin install --source yourname/alonabot-plugin-todo --yes

# 从本地平台归档安装
alonabot plugin install ./alonabot-plugin-todo-1.0.0-linux-amd64.tar.gz --yes

# 查看已安装组件
alonabot plugin list

# 停用、启用、重启与重载配置
alonabot plugin disable alonabot-plugin-todo --yes
alonabot plugin enable alonabot-plugin-todo
alonabot plugin restart alonabot-plugin-todo
alonabot plugin reload alonabot-plugin-todo

# 固定版本 / 更新到最新版
alonabot plugin pin alonabot-plugin-todo 1.0.0
alonabot plugin update alonabot-plugin-todo --yes

# 回退到保留的代次（程序、配置与受管数据库一并恢复）
alonabot plugin rollback alonabot-plugin-todo <代次ID> --yes

# 卸载（保留数据 / 删除数据 / 删除数据与配置）
alonabot plugin uninstall alonabot-plugin-todo --yes
alonabot plugin uninstall alonabot-plugin-todo --purge-data --yes
alonabot plugin uninstall alonabot-plugin-todo --purge --yes
```

先运行不带 `--yes` 的命令预览受影响对象，确认后再加 `--yes` 执行。回退会舍弃目标代次之后写入的数据；保留的代次 ID 可在 WebUI 组件详情查看。

:::caution 只安装信任的组件
组件以普通进程运行，拥有与 Core 相同的系统权限，可以读写本机上 Core 能访问的一切。
:::

如需在本地使用第三方 Adapter 热开发插件或调试 Adapter 源码，见[第三方 Adapter 联调与开发](../platforms/development.md)。

### 在聊天中安装和更新

启用 Builtin 插件后，机器人管理员可以在聊天中发送：

```text
/plugin install yourname/alonabot-plugin-todo
/plugin update todo
```

`update` 接受组件的名称或 ID。Builtin 不能用这条命令更新自己，请在 WebUI 或 CLI 中更新。管理员也可以直接让 Agent 安装或更新组件，但 Agent 和 Builtin 同样要在 WebUI 或 CLI 中更新。

聊天更新从组件来源仓库获取最新 GitHub Release。版本相同时保持运行。最新发布版本较低、目标正在处理这次调用，或更新会影响依赖它的组件时，Core 会拒绝更新。插件开发示例见[管理组件](../advanced/packages.md)。

## 机器人管理员

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
```

## 平台账号

```sh
# 创建账号：Adapter 组件 ID、实例名、账号配置 JSON
alonabot adapter instance create alonabot-adapter-telegram main --config tg.json

alonabot adapter instance list
alonabot adapter instance stop main
alonabot adapter instance start main
alonabot adapter instance delete main
```

`tg.json` 为该账号的配置对象，例如 `{"token": "..."}`。

## 休眠策略 {#休眠策略}

`sleep.mode` 为缺省的 `component_idle` 时，可以在运行中随时查看或调整单个插件/Agent 的休眠策略，立即生效（详见[节省内存](settings.md#节省内存)）：

```sh
# 查看全局设置与各组件当前休眠策略及运行态
alonabot plugin sleep

# 查看单个组件
alonabot plugin sleep alonabot-plugin-todo

# 设为永不休眠、自定义空闲时长或恢复自动判定
alonabot plugin sleep alonabot-plugin-todo never
alonabot plugin sleep alonabot-plugin-todo 30m
alonabot plugin sleep alonabot-plugin-todo auto
```

## 日志

```sh
# 最近的日志
alonabot logs

# 持续输出新日志
alonabot logs --follow

# 筛选指定组件与最低级别
alonabot logs --source alonabot-plugin-todo --level error

# 查看指定日期的历史日志
alonabot logs --date 2026-11-18

# 按调用追踪 ID 筛选
alonabot logs --trace 0123456789abcdef0123456789abcdef
```

日志文件位于数据目录的 `logs/` 下。临时调整全局或单个组件的日志级别：

```sh
alonabot logs level
alonabot logs level alonabot-plugin-todo debug
alonabot logs level global info
```

按追踪 ID 读取步骤树、关联日志与 Agent 执行记录，见[管理 API 参考](../reference/admin-api.md#日志追踪执行记录与模型用量)。

## 备份与恢复

备份前先停止 Core，再复制**整个数据目录**（仅复制 `state.sqlite` 不包含插件受管数据库与配置）。恢复时同样先停止 Core，用备份替换整个数据目录后再启动；备份之后产生的数据会丢失。

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 1. 停止 Core（按部署方式择一执行）
# Docker:  docker compose down
# Linux:   sudo systemctl stop alonabot.service
# macOS:   launchctl bootout gui/$(id -u)/io.github.alonabot

# 2. 备份整个数据目录
cp -a ./data ./data-backup-20261221

# 3. 恢复（先确保 Core 已停止）
rm -rf ./data
cp -a ./data-backup-20261221 ./data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 1. 停止 Core 进程或容器（例如 docker compose down）

# 2. 备份整个数据目录
Copy-Item -Recurse -Force .\data .\data-backup-20261221

# 3. 恢复（先确保 Core 已停止）
Remove-Item -Recurse -Force .\data
Copy-Item -Recurse -Force .\data-backup-20261221 .\data
```

</TabItem>
</Tabs>

插件连接的外部数据库以及数据目录之外的自管文件不在其中，请按对应插件文档单独备份。

## 诊断包

导出包含近期日志、设置和组件信息的诊断包（Core 停止时同样可用）：

```sh
alonabot diagnose --data-dir ./data -o diagnose.zip
```

密钥和 token 会自动遮盖，但日志中可能仍含聊天内容，外发前请先检查。完整子命令与参数见 [CLI 参考](../reference/cli.md)。

## 管理 API

通过 HTTP 脚本执行 Core 重启/停机/自更新、读取资源遥测、按四步乐观并发流程应用组件配置、查询追踪与模型用量、管理实时任务/工具确认或测试渲染服务，请见[管理 API 参考](../reference/admin-api.md)。
