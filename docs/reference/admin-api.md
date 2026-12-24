---
title: 管理 API 参考
description: AlonaBot v0.7.0 Core 管理 HTTP API v3 端点、认证方式与请求示例。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Core 管理 API 主版本 3 挂载在 `/api/v3/`，浏览器会话认证挂载在 `/api/auth/`。所有示例假定 Core 运行在默认地址 `http://127.0.0.1:7650`；如果修改了 `base_url`，请替换为实际地址并保持请求 `Host` 与 `base_url` 一致。

## 认证与错误格式

脚本和外部客户端通过 `Authorization: Bearer <管理 token>` 认证，写请求使用 `Content-Type: application/json`。读取本机持久令牌并保存到当前终端环境变量：

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
alonabot admin-token show --data-dir ./data
export ALONABOT_ADMIN_TOKEN="<管理 token>"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
alonabot admin-token show --data-dir .\data
$env:ALONABOT_ADMIN_TOKEN = "<管理 token>"
$headers = @{ Authorization = "Bearer $env:ALONABOT_ADMIN_TOKEN" }
```

</TabItem>
</Tabs>

管理接口出错时返回 JSON `{"code":"FAILED_PRECONDITION","safe_message":"..."}`（认证错误返回纯文本 `401`）：

| HTTP 状态 | 含义 |
| --- | --- |
| `400` | `INVALID_ARGUMENT`（参数或 JSON 无效） |
| `403` | `PERMISSION_DENIED` |
| `404` | `NOT_FOUND` |
| `409` | `ALREADY_EXISTS`、配置基线陈旧、生命周期并发冲突、确认已失效（`CONFIRMATION_GONE`），或需二次确认（`{"affected":["..."]}`） |
| `412` | `FAILED_PRECONDITION` |
| `501` | `UNSUPPORTED` |
| `503` | `UNAVAILABLE` |

## Core 生命周期与自更新

客户端应先查询 `GET /api/v3/core/lifecycle`，按返回的能力标记（`can_restart`、`can_shutdown`、`can_self_update`）决定可执行的操作：

| 端点 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /api/v3/core/lifecycle` | 无 | 查询运行环境（`native` / `container` / `managed`）与能力守卫 |
| `POST /api/v3/core/lifecycle/restart` | 空或 `{}` | 触发优雅重启，接纳后返回 `202` |
| `POST /api/v3/core/lifecycle/shutdown` | `{"confirm":true}` | 触发优雅停机，接纳后返回 `202` |
| `GET /api/v3/core/update/status` | 无 | 查询当前或最近一次自更新阶段与下载字节数 |
| `POST /api/v3/core/update/apply` | `{}` 或 `{"target_version":"0.7.1"}` | 下载、校验并原子替换 Core（保留 `.bak`），接纳后返回 `202` |

:::note 环境限制
容器环境通过拉取新镜像并沿用原数据卷重建升级，Windows 在宿主机替换发行归档，开发构建与开发组件模式禁用自更新；上述场景 `can_self_update` 为 `false`，`update/apply` 返回 `412`。组件管理任务执行期间发起 Core 生命周期操作返回 `409`。
:::

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 查询能力
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/core/lifecycle

# 重启 Core
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{}' \
  http://127.0.0.1:7650/api/v3/core/lifecycle/restart

# 停机（须显式 confirm: true）
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"confirm":true}' \
  http://127.0.0.1:7650/api/v3/core/lifecycle/shutdown

# 查询更新状态 / 发起自更新
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/core/update/status

curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"target_version":"0.7.1"}' \
  http://127.0.0.1:7650/api/v3/core/update/apply
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 查询能力
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/core/lifecycle" -Headers $headers

# 重启 Core
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/core/lifecycle/restart" `
  -Headers $headers -ContentType "application/json" -Body '{}'

# 停机（须显式 confirm: true）
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/core/lifecycle/shutdown" `
  -Headers $headers -ContentType "application/json" -Body '{"confirm":true}'

# 查询更新状态 / 发起自更新
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/core/update/status" -Headers $headers

Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/core/update/apply" `
  -Headers $headers -ContentType "application/json" -Body '{"target_version":"0.7.1"}'
```

</TabItem>
</Tabs>

`GET /api/v3/core/lifecycle` 示例响应：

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

## 资源遥测

`GET /api/v3/core/telemetry?window=5m|15m|30m` 返回宿主机摘要、Core 与各组件进程树的 CPU%、常驻内存（RSS）与运行时长，以及按角色汇总和内存环形历史（默认 `30m`，非法窗口返回 `400`）。部分采样失败时仍返回已取得的读数并附 `error` 字段。

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  "http://127.0.0.1:7650/api/v3/core/telemetry?window=15m"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/core/telemetry?window=15m" -Headers $headers
```

</TabItem>
</Tabs>

示例响应（节选）：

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

## 组件配置应用（四步乐观并发）

配置修订号（`active_revision`）独立于程序代次（`active_generation`）。Core 按字段的 `reload` 策略热应用或重启组件，基线变化时返回 `409`，确定失败时保留原生效配置。

1. `GET /api/v3/plugins/{id}/config` 读取 `active_generation` 与 `active_revision`（密钥字段显示为 `{"$secret_set":true}`，提交修改时不要回传掩码）。
2. `PATCH /api/v3/plugins/{id}/config/pending` 提交 `base_generation`、`base_revision` 与 RFC 7396 `patch`（或用 `PUT` 提交完整 `config`）。若响应已含 `operation`，表示 Core 已发起应用，可直接读取 `operation.state`；否则继续第 3 步。
3. `POST /api/v3/plugins/{id}/config/apply` 提交同一 `base_generation`、`base_revision` 和客户端生成的唯一 `operation_id`。
4. `GET /api/v3/plugins/{id}/config/operations/{operation_id}` 核对最终结果（`state` 为 `applied`、`failed` 或 `unknown`；`POST` 响应丢失时用同一 `operation_id` 重查）。

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 1. 读取当前配置、代次与修订号
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config

# 2. 写入待生效补丁
curl -sS -X PATCH -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"base_generation":"gen_01","base_revision":3,"patch":{"limit":30}}' \
  http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/pending

# 3. 提交应用（仅当第 2 步未返回 operation 时调用）
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"operation_id":"op-20261221-01","base_generation":"gen_01","base_revision":3}' \
  http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/apply

# 4. 查询应用结果
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/operations/op-20261221-01
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 1. 读取当前配置、代次与修订号
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config" -Headers $headers

# 2. 写入待生效补丁
Invoke-RestMethod -Method Patch -Uri "http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/pending" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"base_generation":"gen_01","base_revision":3,"patch":{"limit":30}}'

# 3. 提交应用（仅当第 2 步未返回 operation 时调用）
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/apply" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"operation_id":"op-20261221-01","base_generation":"gen_01","base_revision":3}'

# 4. 查询应用结果
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/plugins/alonabot-plugin-todo/config/operations/op-20261221-01" -Headers $headers
```

</TabItem>
</Tabs>

操作结果示例响应：

```json
{
  "operation_id": "op-20261221-01",
  "state": "applied",
  "mode": "hot",
  "revision": 4,
  "changed_paths": ["limit"]
}
```

## 机器人账号

账号 ID 在所有 Adapter 中唯一，路径中直接使用账号 ID：

| 端点 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /api/v3/instances` | 无 | 列出账号，`state` 为 `running`、`reconnecting`、`failed` 或 `stopped`，`safe_error` 说明重连或失败原因 |
| `POST /api/v3/instances` | 见下方示例 | 在指定的 Adapter 组件下创建账号 |
| `GET /api/v3/instances/{id}` | 无 | 读取配置，密钥已遮盖 |
| `PUT /api/v3/instances/{id}` | `{"config":{...}}` | 保存已有账号的配置，省略的密钥保持不变；账号不存在返回 `404` |
| `DELETE /api/v3/instances/{id}` | 无 | 删除账号 |
| `POST /api/v3/instances/{id}/start`、`POST /api/v3/instances/{id}/stop` | 无 | 启动或停止账号 |

创建账号的请求体：

```json
{
  "package_id": "alonabot-adapter-telegram",
  "instance_id": "main",
  "config": { "token": "123456:ABC" }
}
```

该平台已由其他组件提供时，创建返回受影响的账号。加上 `"confirm": true` 再次提交会改用新组件，**并清除原有账号配置**。

## 命令策略

`GET` / `PUT /api/v3/plugins/{id}/policies` 读取或修改插件的命令策略。每条命令分别返回组件声明的权限和应用覆盖后的权限，`all` 表示全部满足，`any` 表示满足其一：

```json
{
  "declared_permission": {"all": {"children": [{"user": "admin"}, {"user": "chat_admin"}]}},
  "effective_permission": {"any": {"children": [{"user": "admin"}, {"user": "chat_admin"}]}}
}
```

任何人可用时值为 `{"anyone":true}`。`overrides` 按作用域列出覆盖。写入 `permissions` 时，`null` 继承上层，`[]` 允许任何人，非空列表表示满足其一。

## 日志、追踪、执行记录与模型用量

| 端点 | 说明 |
| --- | --- |
| `PUT /api/v3/logs/message-content` | 提交 `{"message_content":false}` 立即在日志摘要中隐藏消息正文，改为字数和媒体占位 |
| `GET /api/v3/traces/{id}/spans` | 按 32 位十六进制 `trace_id` 查询调用步骤树（支持 `parent_span_id`、`span_id`、`limit`、`cursor`） |
| `GET /api/v3/traces/{id}/logs` | 查询关联日志（支持 `span_id`、`scope=direct\|subtree`、`limit`、`cursor`） |
| `GET /api/v3/traces/{id}/executions` | 按开始时间升序返回本次追踪下的 Agent 执行记录 |
| `GET` / `PUT /api/v3/logs/execution-settings` | 读写执行记录采集开关（即时生效）与分级保留天数（重启生效）；`PUT` 仅更新提交的字段 |
| `GET /api/v3/usage` | 从状态库按时间范围汇总模型请求、回退、限流冷却、延迟与 Token 用量（关闭文件日志后仍可用） |

`GET /api/v3/usage` 查询参数：

- **必填**：`from`、`to`（Unix 毫秒，前闭后开 `[from, to)`）、`bucket`（`hour` 或 `day`）。
- **可选**：`timezone`（IANA 时区名，默认 Core 本地时区）、精确筛选 `instance`、`user`、`chat`、`plugin`、`provider`、`model`。

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 隐藏日志中的消息正文
curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"message_content":false}' \
  http://127.0.0.1:7650/api/v3/logs/message-content

# 查询追踪步骤、关联日志与 Agent 执行记录
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/spans

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/logs

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/executions

# 读取并更新执行记录采集与保留设置
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/logs/execution-settings

curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"capture_context":true,"capture_response":true,"capture_tools":true,"execution_max_age_days":30,"body_max_age_days":7,"preview_max_age_days":7}' \
  http://127.0.0.1:7650/api/v3/logs/execution-settings

# 查询模型用量汇总
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  "http://127.0.0.1:7650/api/v3/usage?from=1766188800000&to=1766275200000&bucket=hour&timezone=Asia/Shanghai"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 隐藏日志中的消息正文
Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v3/logs/message-content" `
  -Headers $headers -ContentType "application/json" -Body '{"message_content":false}'

# 查询追踪步骤、关联日志与 Agent 执行记录
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/spans" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/logs" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/traces/0123456789abcdef0123456789abcdef/executions" -Headers $headers

# 读取并更新执行记录采集与保留设置
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/logs/execution-settings" -Headers $headers

Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v3/logs/execution-settings" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"capture_context":true,"capture_response":true,"capture_tools":true,"execution_max_age_days":30,"body_max_age_days":7,"preview_max_age_days":7}'

# 查询模型用量汇总
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/usage?from=1766188800000&to=1766275200000&bucket=hour&timezone=Asia/Shanghai" -Headers $headers
```

</TabItem>
</Tabs>

`GET /api/v3/usage` 示例响应（节选）：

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
  "trend": [],
  "models": [],
  "users": [],
  "chats": [],
  "plugins": [],
  "keys": []
}
```

## 实时任务与工具确认

| 端点 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /api/v3/execution/tasks` | 无 | 列出运行中的 Agent 任务与 Core 待处理的工具确认；Agent 离线时 `agent_online` 为 `false`，仍返回 `confirmations` |
| `POST /api/v3/execution/tasks/{run_id}/cancel` | 无 | 请求官方 Agent 取消指定 `run_id` 的任务，并写入审计日志与执行事件 |
| `POST /api/v3/execution/confirmations/{id}` | `{"decision":"allow"}` 或 `{"decision":"deny"}` | 处理待确认项；与聊天按钮共用锁，已超时、已处理或已作废返回 `409`（`CONFIRMATION_GONE`） |

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 列出实时任务与待确认项
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/execution/tasks

# 取消运行中的 Agent 任务
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/execution/tasks/run_01/cancel

# 批准或拒绝工具确认
curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{"decision":"allow"}' \
  http://127.0.0.1:7650/api/v3/execution/confirmations/confirm_01
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 列出实时任务与待确认项
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/execution/tasks" -Headers $headers

# 取消运行中的 Agent 任务
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/execution/tasks/run_01/cancel" -Headers $headers

# 批准或拒绝工具确认
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/execution/confirmations/confirm_01" `
  -Headers $headers -ContentType "application/json" -Body '{"decision":"allow"}'
```

</TabItem>
</Tabs>

`GET /api/v3/execution/tasks` 示例响应：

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

## 渲染服务

| 端点 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /api/v3/core/render` | 无 | 读取 `render` 设置，令牌仅返回 `{"$secret_set":true}` |
| `PUT /api/v3/core/render` | `{"enabled":true,"endpoint":"...","token":"..."}` | 更新设置并立即对下一次渲染生效；省略字段保持原值，`token` 传 `null` 或 `""` 清除 |
| `GET /api/v3/core/render/status` | 无 | 返回 `status`（`ready`、`disabled`、`unconfigured`、`restricted_unsupported`、`unavailable`）与 `/healthz` 引擎能力 |
| `POST /api/v3/core/render/test` | 空或 `{}` | 用已保存设置执行一次受限 Chromium 试渲染，返回 Base64 PNG 预览、尺寸与耗时，或脱敏的 `error_stage` 与 `error` |

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 保存渲染服务设置
curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"endpoint":"http://127.0.0.1:8999","token":"${RENDER_TOKEN}"}' \
  http://127.0.0.1:7650/api/v3/core/render

# 读取设置、检查状态并执行试渲染
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/core/render

curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/core/render/status

curl -sS -X POST -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" -d '{}' \
  http://127.0.0.1:7650/api/v3/core/render/test
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 保存渲染服务设置
Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v3/core/render" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"enabled":true,"endpoint":"http://127.0.0.1:8999","token":"${RENDER_TOKEN}"}'

# 读取设置、检查状态并执行试渲染
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/core/render" -Headers $headers
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/core/render/status" -Headers $headers

Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:7650/api/v3/core/render/test" `
  -Headers $headers -ContentType "application/json" -Body '{}'
```

</TabItem>
</Tabs>

`GET /api/v3/core/render/status` 示例响应：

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

## 消息归档策略 {#消息归档策略}

`GET /api/v3/profiles/{id}/history` 读取指定 Profile（含 `default`）的消息归档策略，`PUT` 提交完整策略对象替换原设置。`days` 省略或为 `0` 时保留 30 天，`per_session` 省略或为 `0` 时不限条数，先达到任一上限即清理。

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
# 读取 default 的归档策略
curl -sS -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  http://127.0.0.1:7650/api/v3/profiles/default/history

# 开启归档并设置保留 30 天、单会话最多 10000 条
curl -sS -X PUT -H "Authorization: Bearer $ALONABOT_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"days":30,"per_session":10000}' \
  http://127.0.0.1:7650/api/v3/profiles/default/history
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
# 读取 default 的归档策略
Invoke-RestMethod -Uri "http://127.0.0.1:7650/api/v3/profiles/default/history" -Headers $headers

# 开启归档并设置保留 30 天、单会话最多 10000 条
Invoke-RestMethod -Method Put -Uri "http://127.0.0.1:7650/api/v3/profiles/default/history" `
  -Headers $headers -ContentType "application/json" `
  -Body '{"enabled":true,"days":30,"per_session":10000}'
```

</TabItem>
</Tabs>

关于 Profile 管理与归档权限提示，见[配置文件（Profile）](../usage/profiles.md#message-archive)。
