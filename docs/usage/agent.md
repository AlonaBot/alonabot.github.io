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
- 仅填 `["text"]`：显式声明纯文本模型（`text` 不能与其他模态混写）。
- 填写 `["image"]`（或组合 `image`、`file`、`video`、`audio`）：声明支持对应媒体输入（文本默认支持）。旧配置中的 `image_input: true` 加载时自动迁移为 `["image"]`。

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

## 怎么触发

| 方式 | 说明 |
| --- | --- |
| `/ask <内容>` | 随时可用 |
| 自由对话 | 不用命令直接发言，由 **Free conversation triggers**（`private`、`mention`、`wake_word`）控制 |
| 唤醒词 | 消息包含 **Wake words** 中的词时触发 |

群聊建议只开启 `mention` 或 `wake_word`，避免机器人回复每条消息。

## 聊天中的命令

| 命令 | 权限 | 作用 |
| --- | --- | --- |
| `/ask <内容>` | 所有人 | 发起对话 |
| `/new`（别名 `/reset`） | 共享群会话仅限机器人管理员；个人会话由本人操作 | 清空对话历史与压缩检查点 |
| `/compact [保留重点]` | 共享群会话仅限机器人管理员；个人会话由本人操作 | 手动压缩上下文，如 `/compact 保留文件路径` |
| `/agent on`、`/agent off` | 机器人管理员 | 开关自由对话 |
| `/persona [名字]` | 机器人管理员 | 查看或切换人格 |
| `/provider [名字]` | 机器人管理员 | 查看或切换模型 |
| `/profile [名字]` | 机器人管理员 | 查看或切换当前会话的配置文件 |

使用 `/compact` 前，确认当前聊天模型的有效 `context_window` 大于 `max_output_tokens`；`summary` 模式可附带保留重点，`truncate` 模式直接发送 `/compact`。群聊默认共享会话（`member_sessions: false`），群主或群管理员也须具备机器人管理员身份才能重置或压缩共享会话。

## 常用配置项

| 配置项 | 含义 |
| --- | --- |
| `chat_model` | 默认聊天模型 |
| `fallback_chat_models` | 主模型失败时依次回退的备用模型 |
| `default_persona` | 默认人格（在 Agent 页面管理人格内容） |
| `history_entries` | 每次附带的历史消息条数 |
| `member_sessions` | 群聊按成员隔离会话，或全群共享会话 |
| `image_caption_model` | 不支持直接看图时用于转述图片的视觉模型 |
| `skills_dir` | 外部技能文件目录 |
| `llm_service_allowed_plugins` | 允许调用共享大模型服务的插件列表，缺省 `["*"]` |

模型、人格与触发方式均可按[配置文件（Profile）](profiles.md)为不同群聊单独覆盖。

## 工具调用与确认 {#工具调用与确认}

模型除调用插件和 MCP 工具外，还可发现并调用当前 Adapter 实例声明的平台动作。开启工具搜索（`tool_search`）后，Agent 先加载名称与简短说明，按需拉取完整参数；同一会话、实例与 Profile 会在后续轮次复用已发现的工具与消息格式，`/new` 清空工作集。

:::caution 启用前核对平台动作策略
**平台动作缺省为允许**，包括禁言、退群、账号查询等高影响操作。机器人的平台权限不等于发起用户的权限。启用 Agent 前，请在 WebUI 的**配置文件 → 工具**中按平台、动作和版本将禁止执行的操作设为**拒绝**，将需人工核对的操作设为**确认**。
:::

无法向可信用户发起确认的后台任务不会执行需确认的动作。等待中的工具确认可由发起用户在聊天中点击按钮处理，也可由管理员在 WebUI 或通过[管理 API](../reference/admin-api.md#实时任务与工具确认)批准或拒绝。插件声明工具、可见性与确认回调见[工具开发](../advanced/tools.md)。

## 执行记录、用量与实时任务

- **执行记录**：Agent 向 Core 上报每个轮次的阶段记录（`queue`、`context`、`model`、`tool`、`confirmation`、`delivery`、`run`），正文采集开关与分级保留天数见[设置](settings.md#执行记录与分级保留)。
- **用量统计与实时任务**：管理员可在 WebUI 的**日志与追踪**、**实时任务**页查看或取消运行中的轮次，也可通过[管理 API](../reference/admin-api.md#日志追踪执行记录与模型用量)查询执行记录、模型用量与实时任务。

## 记忆与替换

Agent 内置跨对话记忆，可在 WebUI 的 Agent 页面查看和编辑。不需要 AI 功能时可直接停用或卸载 Agent（仅影响依赖大模型服务的插件），也可使用 `--replace` 替换为社区 Agent 组件。
