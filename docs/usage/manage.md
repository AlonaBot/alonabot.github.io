---
title: 安装插件与日常管理
description: 安装、更新、停用插件，看日志，导出诊断信息。
---

这些操作都可以在 WebUI 里点按钮完成。这一页介绍命令行的做法，适合没有浏览器的服务器或写脚本。

## 准备

以下命令在启动 Core 的目录执行，使用同一数据目录；使用其他数据目录时加 `--data-dir <数据目录>`。

管理命令连接正在运行的 Core，自动读取同一数据目录的管理凭据。需要指定其他凭据时：

```fish
set -gx ALONABOT_ADMIN_TOKEN '你的管理 token'
```

或者把 token 存在文件里，每次加 `--token-file <文件>`。

## 插件

```sh
# 从 GitHub 安装
alonabot install --source yourname/alonabot-plugin-todo --yes

# 从下载好的文件安装
alonabot install ./alonabot-plugin-todo-1.0.0-linux-amd64.tar.gz --yes

# 看装了什么
alonabot list

# 停用、启用
alonabot disable alonabot-plugin-todo --yes
alonabot enable alonabot-plugin-todo

# 更新到最新版本
alonabot update alonabot-plugin-todo --yes

# 更新后有问题，指定要恢复的代次（数据也一起恢复）
alonabot rollback alonabot-plugin-todo <代次ID>

# 卸载，保留数据
alonabot uninstall alonabot-plugin-todo --yes

# 卸载并删除数据
alonabot uninstall alonabot-plugin-todo --purge-data --yes
```

回退前在 WebUI 的组件详情中查看保留的代次 ID。先运行不带 `--yes` 的命令查看受影响内容，确认后再加 `--yes` 执行；回退会舍弃目标代次之后的数据。

:::caution 只安装信任的插件
插件是普通程序，拥有和 Core 相同的系统权限，能读写这台机器上 Core 能访问的一切。
:::

## 用第三方 Adapter 联调插件

通过源码仓库地址安装第三方 Adapter，确认来源后执行安装。

假设你要热开发的插件在 `./my-plugin`，先在终端一启动开发用 Core：

```sh
alonabot run ./my-plugin --data-dir ./qq-dev-data --log-level debug
```

在同一工作目录打开终端二，设置这次启动生成的管理 token，然后安装 Adapter、添加账号。下面的仓库地址和组件 ID 是示例，请替换成实际项目的值；`qq-account.json` 按该 Adapter 的账号配置说明填写。

```fish
set -gx ALONABOT_ADMIN_TOKEN '这次启动的管理 token'

# 先查看首次信任提示，再确认安装
alonabot install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data
alonabot install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data --yes

# 创建账号时会绑定组件，并启用 Adapter、启动账号
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-dev-data
```

随后通过 QQ 给机器人发消息即可联调。保存 `./my-plugin` 中的代码会触发自动编译和重启；已安装的 Adapter 沿用安装版本。要热开发 Adapter 本身，见[从第三方源码调试](../develop/adapter.md#从第三方源码调试)。

## 机器人管理员

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
```

## 平台账号

```sh
# 添加：平台的组件 ID、账号名、配置文件
alonabot adapter instance create alonabot-adapter-telegram main --config tg.json

alonabot adapter instance stop main
alonabot adapter instance start main
alonabot adapter instance delete main
```

`tg.json` 的内容就是这个账号的设置，例如 `{"token": "..."}`。

## 看日志

```sh
# 最近的日志
alonabot logs

# 持续显示新日志
alonabot logs --follow

# 只看某个插件的错误
alonabot logs --source alonabot-plugin-todo --level error

# 某一天的
alonabot logs --date 2026-11-18
```

日志文件在数据目录的 `logs/` 下，按天一个文件。Core 还把命令、事件、定时任务和派生调用记录到独立的追踪库。管理 API 可按追踪 ID 通过 `GET /api/v2/traces/{id}/spans` 读取步骤，通过 `GET /api/v2/traces/{id}/logs` 读取关联日志。

临时调高某个插件的日志详细程度：

```sh
alonabot log-level alonabot-plugin-todo debug
```

## 备份与恢复

备份前先停止 Core，再复制整个数据目录。只复制 `state.sqlite` 不够，它不包含插件的数据。

恢复时同样先停止 Core，用备份替换整个数据目录后再启动。备份之后产生的数据会丢失。

插件自己连接的外部数据库，以及数据目录之外的文件，不在其中，按该插件的说明单独备份。

## 遇到问题时

导出诊断包，里面有最近的日志、设置和组件信息：

```sh
alonabot diagnose --data-dir <数据目录> -o diagnose.zip
```

密钥和 token 会被自动遮盖。但日志里可能有聊天内容，发给别人之前请自己检查一遍。

Core 没在运行时这个命令也能用。

完整的命令和参数见 [CLI 参考](../reference/cli.md)。

## Core 重启、停机与更新

使用配套 WebUI 的 Core 控件执行重启、停机或更新。管理 API 使用 `/api/v2/`，认证使用 `/api/auth/`。管理 API 客户端先查询 `GET /api/v2/core/lifecycle`，按返回的能力提供操作：

| 端点 | 请求 |
| --- | --- |
| `POST /api/v2/core/lifecycle/restart` | 空体或 `{}`，接纳后返回 202 |
| `POST /api/v2/core/lifecycle/shutdown` | `{"confirm":true}`，接纳后返回 202 |
| `GET /api/v2/core/update/status` | 查询更新状态 |
| `POST /api/v2/core/update/apply` | 可选 `target_version` |

自更新下载、校验并原子替换 Core，保留 `.bak` 备份。容器通过拉取新镜像并使用原数据卷重建来升级；Windows 在宿主机替换发行归档。开发构建和开发组件模式关闭自更新；重启能力取决于启动入口是否支持接管。

## 查看资源占用

`GET /api/v2/core/telemetry?window=5m|15m|30m` 返回宿主机摘要、Core 和各组件进程树的 CPU、常驻内存与运行时长，以及按角色汇总和历史。默认窗口 `30m`，最近 30 分钟历史保存在内存。部分采样失败时，读数与错误共同返回。

## 通过 API 应用组件配置

1. 用 `GET /api/v2/plugins/{id}/config` 读取当前配置及其 `active_generation` 和 `active_revision`。
2. 用 `PATCH /api/v2/plugins/{id}/config/pending` 提交变更。JSON 正文将上一步的两个值分别填入 `base_generation` 和 `base_revision`，将变更填入 `patch`，例如 `"patch": {"limit": 30}`。
3. 根据 PATCH 的成功响应继续。
   - 返回 `operation` 时，Core 已发起应用。读取 `operation.state` 和 `operation.error_message`。状态为 `applied` 表示已生效，为 `failed` 表示应用失败。状态未定时，用返回的 `operation.operation_id` 查询原操作。
   - PATCH 仅保存待生效配置、未返回 `operation` 时，调用 `POST /api/v2/plugins/{id}/config/apply`，提交相同的 `base_generation` 和 `base_revision`，并为本次应用生成唯一的 `operation_id`。

用 `GET /api/v2/plugins/{id}/config/operations/{operation_id}` 查询应用结果。POST 响应丢失时，使用原请求的 `operation_id` 查询。基线已变化时返回 409，重新读取配置再编辑。配置修订独立于程序代次。Core 按字段策略热应用或重启组件，确定失败时保留有效配置修订。

## 隐藏日志中的消息文字

`log.message_content` 默认为 `true`。在 Core 设置中改为 `false`，或向 `PUT /api/v2/logs/message-content` 提交 `{"message_content":false}` 即时生效；摘要改为显示字数和媒体占位。消息与启动日志提供独立可读的摘要；事件处理命中放在 DEBUG，控制台 INFO、DEBUG 隐去源码位置。
