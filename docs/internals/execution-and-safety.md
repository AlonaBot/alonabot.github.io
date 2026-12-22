---
title: 执行治理、工具确认与可观测性
description: Core 如何串联 Trace/Span 调用追踪、Agent 执行记录与模型用量、工具确认与作废、实时任务管理及渲染服务边界。
---

import ExecutionConfirmFlow from "@site/src/components/ExecutionConfirmFlow";

随着插件协作与 AI Agent 具备调用工具和平台动作的能力，Core 不仅负责转发消息，还承担**执行治理**与**全链路可观测性**：让每一次调用可追踪、每一次高风险工具调用可审批或取消、每一笔模型消耗可计量且受保留期约束。

## 执行、确认与落盘闭环

<ExecutionConfirmFlow />

## 调用追踪（Trace / Span）与日志归属

- **根调用与派生步骤**：每次入站事件、定时任务或外部触发都会在 Core 生成唯一 `trace_id`（同一入站事件若触发多个独立根，可通过事件 ID 关联）。Core 及组件之间的每次路由、RPC、发送和工具执行都会记录为带 `span_id` 与父步骤关系的 Span。
- **日志自动归属**：插件内直接使用 Go 标准库 `log/slog` 写日志，SDK 会自动从当前调用上下文及派生协程关联组件来源与 `trace_id`，在 WebUI 追踪详情里与各步骤并排展示；即使关闭追踪持久化，日志仍保留组件归属。
- **日志位置与采集缺口**：日志文件按卷切分并记录稳定位置索引；若因轮转、过载或历史文件缩短导致某段追踪缺失，Core 会显式标记**采集缺口**（Capture gap）或推进索引修订代次，让分页与实时流明确失效而非静默漏数据。

## Agent 执行记录与模型用量

官方 Agent 完成一轮模型或工具调用后，通过受隔离的内部服务向 Core 上报两类数据（写入 `trace.sqlite`）：

1. **执行记录（Execution Record）**：按 `core_config.json` 的采集开关决定是否保存上下文输入、模型响应和工具调用详情（`capture_context`、`capture_response`、`capture_tools`），在 WebUI 追踪面板中可按 `trace_id` 回溯完整推理与工具链路。
2. **模型用量统计（Model Usage）**：记录 `InputTokens`、`OutputTokens`（其中包含 `ReasoningTokens`）以及缓存读写 Token（`CacheReadTokens` / `CacheWriteTokens`，包含在 `InputTokens` 内）。
   - **分级保留清理**：正文（`body_max_age_days`）、预览（`preview_max_age_days`）与执行记录（`execution_max_age_days`）各自按保留天数自动裁剪，控制数据库体积；汇总模型用量则长期留存。
   - **本人查询与管理视角**：普通用户可在聊天中查询本人消耗的用量，管理员可在 WebUI 与管理 API（`/api/v2/usage`）查看全局统计。

具体配置项见 [系统设置](../usage/settings.md)。

## 工具策略、实时任务与人工确认

模型调用插件工具、MCP 工具或 Adapter 声明的平台动作时，Core 以**操作策略键**（Tool Operation Key，格式为 `组件ID/完整操作名`，如 `mcp/files/write`，在展示名变化时保持稳定）匹配当前 Profile 的三态策略：

| 策略 | Core 行为 |
| --- | --- |
| `allow` | 直接放行执行（平台动作缺省为 `allow`，启用 Agent 前应按需收紧敏感动作） |
| `confirm` | 挂起工具调用并向可信发起人或 WebUI 发送确认请求，展示摘要与副作用级别（`ReadOnly` / `Write` / `Destructive`） |
| `deny` | 拒绝执行，向调用方返回 `PERMISSION_DENIED` |

### 实时任务管理与确认作废（Void）

- **实时任务视图**：正在运行的 Agent 轮次会在 Core 登记实时任务，管理员可通过 WebUI 或 `/api/v2/execution/tasks` 查看状态并随时发起取消。
- **多端审批与防误批作废**：待确认的工具调用既可由聊天内的可信发起人确认，也可由管理员在 WebUI（`/api/v2/execution/confirmations/{id}`）批准或拒绝。若所属轮次被取消、超时或意外结束，Core 会立刻**作废**（void）该待确认项，确保迟到的点击无法重新放行旧操作。
- **后台任务安全默认**：定时任务等没有可信交互用户的后台调用命中 `confirm` 策略时，不会等待人工确认而是直接拒绝执行。
- **内部服务隔离**：上报执行记录、用量与作废待审确认等 Core 内部管理服务受到严格调用方隔离，普通第三方插件无法伪造上报或篡改他人任务的确认状态。

## HTML 渲染服务与受限渲染边界

当插件或 Agent 需要将 HTML、Markdown 或模板转为图片时，Core 仅集中托管渲染服务的开关、地址与鉴权 token（见 [HTML 渲染](../advanced/render.md)）：

- **直连减负**：`sdk/render` 通过当前活跃 Session 向 Core 拉取最新渲染设置后直接请求渲染后端，复用 HTTP 连接池，大体积图片字节不经 Wire Session 中转。
- **受限渲染（`Restricted`）**：渲染大模型生成的不可信内容时，调用方必须显式设置 `Restricted: true` 并指定 `Chromium` 引擎，同时禁止附带本地 `Assets` 和 `BaseURL`。调用前 SDK 会探测后端 `/healthz` 的 `restricted` 能力，不支持时在发包前直接返回 `FAILED_PRECONDITION`，防止脚本执行与内网资源探测。
