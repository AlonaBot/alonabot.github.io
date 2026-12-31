---
title: AI 对话（Agent）
description: 配置大模型对话、工具调用策略、上下文压缩与共享模型能力。
---

Agent 是官方的 AI 对话组件，需要与 Core 共同支持组件协议 3。Docker Compose 已预装；使用归档或安装脚本时，先按[安装官方组件](install.md#安装官方组件)安装。它提供两类能力：

- 在聊天中与大模型对话，并按策略调用插件、MCP 与平台动作工具。
- 为其他插件提供共享模型与 Agent 轮次服务，见[调用大模型](../advanced/llm.md)与[Agent SDK](../advanced/agent-sdk.md)。

## 配置模型

在 WebUI 中打开 Agent 的配置（或在插件详情页/独立模型管理页修改；使用模型管理页前先启用 Agent）：

1. 在 **Providers** 中添加模型服务、协议、接口地址和 API 密钥。
2. 在 **Models** 中添加模型并绑定 Provider。
3. 将 **Chat model** 设为目标聊天模型。

支持的协议：`openai`、`openai-compatible`、`openai-responses`、`anthropic-messages`、`gemini-generate-content`、`ollama-chat`。

在 `models[].input_modalities` 中声明模型接受的输入模态：

- 留空 `[]`：自动从服务商或 `models.dev` 同步模型能力。
- 仅填 `["text"]`：显式声明纯文本模型（与其他模态同选时 `text` 会被忽略）。
- 填写 `["image"]`（或组合 `image`、`file`、`video`、`audio`）：声明支持对应媒体输入（文本默认支持）。

```json
{
  "models": [
    {
      "name": "vision-chat",
      "provider": "example-provider",
      "model": "example-vision",
      "type": "chat",
      "input_modalities": ["image"],
      "context_window": 128000,
      "max_output_tokens": 4096
    }
  ]
}
```

当模型不支持直接看图或消息角色非 `user` 时，Agent 会调用 `image_caption_model` 转述图片。插件调用大模型时的附件限制与错误码见[调用大模型](../advanced/llm.md)。

### 示例：接入 OpenAI 兼容服务

假设服务商提供的接口地址为 `https://llm.example.com/v1`，模型 ID 为 `example-chat`（实际使用时替换为真实值）。等价的 Agent 配置 JSON 如下：

```json title="plugins/alonabot-agent-official/config.json"
{
  "providers": [
    {
      "openai": {
        "name": "example-provider",
        "protocol": "openai-compatible",
        "base_url": "https://llm.example.com/v1",
        "api_keys": [
          { "key": "sk-your-api-key" }
        ]
      }
    }
  ],
  "models": [
    {
      "name": "example-chat-local",
      "provider": "example-provider",
      "model": "example-chat",
      "type": "chat",
      "input_modalities": ["image"],
      "context_window": 128000,
      "max_output_tokens": 4096
    }
  ],
  "chat_model": "example-chat-local"
}
```

配置生效且启用 Agent 后，在聊天中发送 `/ask 用一句话解释什么是待办清单` 验证。

## 技能选择

Agent 的技能管理页展示来源、支持平台与总开关。在**配置文件 → AI → 技能**中调整当前配置。随包文件只读，内容跟随组件生效版本。停用组件会隐藏其技能，休眠期间仍然可用。

模型只看到当前可用技能的名称与简述表格。同名时用户技能保留原名，其余技能自动获得 `recap-2` 等短别名。简述足够时直接遵循，需要细节时按当轮名称调用 `load_skill({"name":"recap-2"})`。随包脚本沿用现有审批策略，在临时副本中运行。批准前请核对来源、版本、路径和参数。

## 怎么触发

| 方式 | 说明 |
| --- | --- |
| `/ask <内容>` | 对话服务开启时可用 |
| 自由对话 | 不用命令直接发言，由 **Free conversation triggers**（`private`、`mention`、`wake_word`）控制 |
| 唤醒词 | 消息包含 **Wake words** 中的词时触发 |

群聊建议只开启 `mention` 或 `wake_word`，避免机器人回复每条消息。

### 控制谁能使用 Agent

- 只需关闭用户聊天时，在当前 AI 配置方案中关闭**对话服务**（`conversation_service_enabled`）。插件仍可调用模型服务和主动对话接口。
- 要同时停用该 Profile 下的 Agent 服务，管理员可发 `/agent off`。Core 也会阻止其他插件代这些会话调用 Agent。用 `/agent on` 恢复。
- `/persona` 和 `/provider` 编辑当前 Agent 方案。改动前核对共用该方案的 Profile，使用默认方案时会改动基础配置。`/busy` 和 `/usage` 默认对所有人开放，可在 WebUI 的**权限**页调整命令权限。

:::warning 升级前核对插件访问范围

升级时，Agent 会自动移除包含 `"*"` 的旧名单。若 `llm_service_allowed_plugins` 或 `hook_allowed_plugins` 中任一已配置的名单缺少 `"*"`（包括空列表），迁移会停止。请先核对已安装插件调用模型、执行钩子和读取会话的权限。确认接受向所有插件开放相应权限后，再删除对应的旧键并重试。对话服务开关只控制用户聊天。

:::

## 聊天中的命令

| 命令 | 权限 | 作用 |
| --- | --- | --- |
| `/ask <内容>` | 所有人 | 发起对话 |
| `/new`（别名 `/reset`） | 共享群会话仅限机器人管理员；个人会话由本人操作 | 清空对话历史与压缩检查点 |
| `/compact [保留重点]` | 共享群会话仅限机器人管理员；个人会话由本人操作 | 手动压缩上下文，如 `/compact 保留文件路径` |
| `/agent on`、`/agent off` | 机器人管理员 | 为使用当前 Profile 的所有会话启用或停用 Agent |
| `/persona [名字]` | 机器人管理员 | 查看或切换人格 |
| `/provider [名字]` | 机器人管理员 | 查看或切换模型 |
| `/profile [名字]` | 机器人管理员 | 查看或切换当前会话的配置文件 |
| `/think [等级\|reset]` | 共享群会话仅限机器人管理员；个人会话由本人操作 | 查看、选择或恢复当前模型的思考等级 |
| `/status` | 所有人 | 查看本人任务的阶段、模型和上下文占用 |
| `/stop` | 本人；共享群的机器人管理员可停止当前任务 | 停止任务，已完成的操作不会撤销 |
| `/queue [内容]` | 所有人 | 查看本人排队数，或在当前任务后另开一轮 |
| `/steer <内容>` | 本人 | 调整正在进行的任务 |
| `/interrupt <内容>` | 本人 | 模型尚未开始回复时，取消并合并内容重发 |
| `/busy [策略\|reset]` | 所有人 | 查看或设置本人在当前会话的忙时策略 |
| `/usage [today\|7d\|30d]` | 所有人 | 查看本人的模型用量 |

使用 `/compact` 前，确认当前聊天模型的有效 `context_window` 大于 `max_output_tokens`；`summary` 模式可附带保留重点，`truncate` 模式直接发送 `/compact`。群聊默认共享会话（`member_sessions: false`），群主或群管理员也须具备机器人管理员身份才能重置或压缩共享会话。

## 全部设置 {#常用配置项}

「可覆盖」表示可在 [Agent 配置方案](profiles.md#presets)中单独设置。人格、MCP 服务器和技能的内容在 WebUI 的 Agent 页面管理。

### 模型与回退

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `providers` | 空 | | 模型服务列表，见[服务商字段](#服务商字段) |
| `models` | 空 | | 模型列表，见[模型字段](#模型字段) |
| `chat_model` | 空 | ✓ | 对话模型 |
| `fallback_chat_models` | 空 | | 主模型失败时依次尝试的备用模型 |
| `cooldown_enabled` | `true` | | 服务商返回限流和恢复时间时，到期前跳过对应的密钥 |
| `proxy_url` | 空 | | 访问模型服务的默认代理，支持 HTTP、HTTPS 和 SOCKS5。留空使用环境变量 |
| `embedding_model` | 空 | | 向量模型，插件请求向量且未指定模型时使用 |
| `image_caption_model` | 空 | ✓ | 对话模型不支持图片时，用来描述图片的模型。留空则只保留图片占位 |
| `image_caption_prompt` | 只描述可见内容 | ✓ | 描述图片时使用的提示词 |

### 触发与回复

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `triggers` | `["private", "mention"]` | ✓ | 自由对话的触发方式：`private` 私聊、`mention` 群聊 @ 或回复机器人、`wake_word` 唤醒词。清空则只响应 `/ask` |
| `wake_words` | 空 | ✓ | 唤醒词列表 |
| `respond_to_bare_mention` | `true` | ✓ | 群聊中只 @ 机器人、没有其他内容时是否回复 |
| `follow_up_seconds` | `15` | ✓ | 群聊中，任务开始后多少秒内发起人补充内容不用再 @，`0` 关闭。平台只上报 @ 消息时不生效 |

### 连续消息与忙时处理

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `merge_messages` | `false` | ✓ | 把同一人连续发送的消息合并成一次提问 |
| `merge_quiet_seconds` | `2` | ✓ | 停止发送多少秒后开始处理，每条新消息重新计时 |
| `merge_max_seconds` | `10` | ✓ | 从第一条消息起最多等待多少秒 |
| `busy_policy` | `auto` | ✓ | 任务进行中又收到消息时如何处理，见下表 |

| `busy_policy` | 行为 |
| --- | --- |
| `auto` | 根据当前阶段自动选择 |
| `queue` | 排队，当前任务完成后另开一轮 |
| `steer` | 在下一次输出或工具调用前调整当前任务 |
| `interrupt` | 模型尚未回复时取消并合并重发，否则排队 |

### 会话与上下文

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `history_entries` | `20` | ✓ | 每次附带的历史条数，`0`～`500` |
| `member_sessions` | `false` | ✓ | 群聊中每个成员使用独立会话。关闭时全群共享 |
| `default_persona` | 空 | ✓ | 默认人格 |
| `show_group_name` | `false` | ✓ | 告诉模型当前的群名 |
| `datetime_prompt` | `true` | ✓ | 告诉模型当前日期和时间 |
| `timezone` | 空 | ✓ | 日期时间和 `/usage` 使用的时区，例如 `Asia/Shanghai`。留空使用主机时区 |

### 上下文压缩

模型的 `context_window` 有效时，对话过长会自动压缩。

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `compression_mode` | `summary` | ✓ | `summary` 把较早的内容写成摘要，`truncate` 直接丢弃较早的轮次 |
| `compression_threshold` | `80` | ✓ | 输入占用达到百分之多少时压缩，`51`～`99` |
| `compression_model` | 空 | ✓ | 写摘要的模型，留空使用当前对话模型 |
| `compression_prompt` | 空 | ✓ | 自定义压缩上下文提示词；填写后替换内置摘要提示词，留空则使用内置提示词 |

### 记忆

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `memory_enabled` | `false` | ✓ | 启用内置的跨对话记忆 |
| `memory_profile_scope` | `global` | | 用户记忆的范围。`global` 在所有聊天中共享；`per_chat` 让群聊只能看到在本群记下的内容，本人私聊仍能看到全部 |

### 工具、技能与插件

| 配置项 | 缺省值 | 可覆盖 | 含义 |
| --- | --- | --- | --- |
| `tool_search` | `true` | ✓ | 让模型按需查找插件和 MCP 工具。关闭后每次请求都附上全部工具定义 |
| `skills` | `{}` | ✓ | 各技能是否启用，未列出的技能启用。在**配置文件 → AI → 技能**中设置 |
| `conversation_service_enabled` | `true` | ✓ | 开启用户对话，包括 `/ask`、自由对话、群聊追问与选项按钮 |
| `turn_result_retention_seconds` | `3600` | | 插件发起的轮次结束后，结果保留多少秒 |

### 服务商字段

`providers` 中每一项的字段：

| 字段 | 缺省值 | 含义 |
| --- | --- | --- |
| `name` | 必填 | 名称，`models[].provider` 用它引用 |
| `protocol` | 随所选模板 | 接口协议，见[配置模型](#配置模型) |
| `base_url` | 随所选模板 | 接口地址 |
| `api_keys` | 空 | 密钥列表，格式为 `[{"key": "..."}]`。不需要鉴权的服务留空 |
| `key_order` | `ordered` | 多个密钥的使用顺序：`ordered` 优先使用靠前的，`round_robin` 轮流使用 |
| `max_attempts` | `3` | 每个对话模型的最大尝试次数，包括第一次 |
| `cooldown` | `inherit` | 限流冷却：`inherit` 跟随 `cooldown_enabled`，`enabled` 开启，`disabled` 关闭 |
| `timeout` | `0` | 等待服务商开始响应的秒数，`0` 不限。不限制流式输出的时长 |
| `stream` | `true` | 流式接收回复 |
| `proxy` | `inherit` | `inherit` 使用 `proxy_url`，`direct` 直连，`custom` 使用本服务商的 `proxy_url` |
| `proxy_url` | 空 | 本服务商的代理地址，`proxy` 为 `custom` 时必填 |
| `headers` | 空 | 附加请求头，格式为 `[{"name": "...", "value": "..."}]` |
| `extra_body` | 空 | 附加到请求体的 JSON 对象，不能覆盖 Agent 自己设置的字段 |

### 模型字段

`models` 中每一项的字段：

| 字段 | 缺省值 | 适用类型 | 含义 |
| --- | --- | --- | --- |
| `name` | 必填 | 全部 | 名称，`chat_model` 等设置用它引用 |
| `provider` | 必填 | 全部 | 服务商名称 |
| `model` | 必填 | 全部 | 服务商的模型 ID |
| `type` | `chat` | | `chat` 对话、`embedding` 向量、`rerank` 重排、`speech_to_text` 语音识别、`text_to_speech` 语音合成、`decision` 决策 |
| `context_window` | `0` | 对话 | 上下文容量（token），`0` 自动获取 |
| `max_output_tokens` | `0` | 对话 | 最大输出 token 数，`0` 自动获取 |
| `input_modalities` | `[]` | 对话 | 支持的输入类型，见[配置模型](#配置模型) |
| `reasoning_levels` | `[]` | 对话 | 可选的思考等级，例如 `["low", "high"]`，留空自动获取 |
| `reasoning_default` | 空 | 对话 | 默认思考等级，须在 `reasoning_levels` 中 |
| `image_max_edge` | `0` | 对话 | 发送前把图片最长边缩小到多少像素，`0` 不缩小 |
| `image_format` | `keep` | 对话 | 缩小后的格式：`keep`、`jpeg`、`png` |
| `image_quality` | `85` | 对话 | 缩小后输出 JPEG 时的质量，`1`～`100` |
| `dimensions` | `0` | 向量 | 向量维度，`0` 使用模型默认值。修改后，插件需要重建已保存的向量 |
| `voice` | 空 | 语音合成 | 声音名称，留空时 OpenAI 用 `alloy`，Gemini 用 `Kore` |
| `tool_call`、`structured_output` | `auto` | 全部 | 是否支持工具调用、结构化输出，仅用于界面展示：`auto`、`supported`、`unsupported` |
| `catalog_entry` | 空 | 全部 | 对应的 [models.dev](https://models.dev) 条目，格式为 `供应商 ID/模型 ID`，自动匹配不准时填写 |

自动获取的值优先来自服务商，其次来自 models.dev。

## 工具调用与确认 {#工具调用与确认}

模型除调用插件和 MCP 工具外，还可发现并调用当前 Adapter 实例声明的平台动作。在途聊天事件中，Core 将平台动作的发现与执行严格隔离在触发本次事件的单个 Adapter 实例及匹配的会话类型（私聊、群聊、频道）内，防止跨平台、跨账号或在不适用的会话类型中误调动作。开启工具搜索（`tool_search`）后，Agent 先加载名称与简短说明，按需拉取完整参数；同一会话、实例与 Profile 会在后续轮次复用已发现的工具与消息格式，`/new` 清空工作集。

:::caution 只启用需要的平台动作
Agent 默认只允许标为只读的平台动作。修改数据、具有破坏性或未标注副作用的动作默认拒绝。要开放禁言等操作，在 WebUI 的**配置文件 → 工具**中将执行策略设为**允许**或**确认**。单独设置用户权限仍沿用原执行策略。

动作还会检查发起用户的权限。例如官方适配器只允许当前群的管理员或机器人管理员让 Agent 禁言、踢人。群管理员的权限只在消息所在的群内有效。可以在 WebUI 的**权限 → 工具调用**中查看每个动作的要求，也可以进一步收紧。
:::

无法向可信用户发起确认的后台任务不会执行需确认的动作。等待中的工具确认可由发起用户在聊天中点击按钮处理，也可由管理员在 WebUI 或通过[管理 API](../reference/admin-api.md#实时任务与工具确认)批准或拒绝。插件声明工具、可见性与确认回调见[工具开发](../advanced/tools.md)。

## 执行记录、用量与实时任务

- **执行记录**：Agent 向 Core 上报每个轮次的阶段记录（`queue`、`context`、`model`、`tool`、`confirmation`、`delivery`、`run`），正文采集开关与分级保留天数见[设置](settings.md#执行记录与分级保留)。
- **用量统计与实时任务**：管理员可在 WebUI 的**日志与追踪**、**实时任务**页查看或取消运行中的轮次，也可通过[管理 API](../reference/admin-api.md#日志追踪执行记录与模型用量)查询执行记录、模型用量与实时任务。

## 记忆与替换

Agent 内置跨对话记忆，可在 WebUI 的 Agent 页面查看和编辑。不需要 AI 功能时可直接停用或卸载 Agent（仅影响依赖大模型服务的插件），也可使用 `--replace` 替换为社区 Agent 组件。
