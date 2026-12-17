---
title: AI 对话（Agent）
description: 让机器人用大模型聊天，并让其他插件共用模型。
---

Agent 是官方的 AI 对话组件。使用平台动作发现时，Agent 和 Core 都需支持组件协议 3。Docker Compose 已预装；使用归档或安装脚本时，先按[安装官方组件](install.md#安装官方组件)安装。它做两件事：

- 让用户和大模型聊天，对话中可以调用插件提供的工具。
- 让其他插件[调用大模型](../advanced/llm.md)，不用各自配置密钥。

## 配置模型

在 WebUI 里打开 Agent 的配置：

1. 在 **Providers** 里添加一个模型服务，填接口地址和 API 密钥。
2. 在 **Models** 里添加要用的模型。
3. 把 **Chat model** 设为其中一个。

支持的接口类型：OpenAI 兼容接口、OpenAI Responses、Anthropic Messages、Gemini、Ollama。市面上大部分模型服务都提供 OpenAI 兼容接口。

插件详情页的 Agent 配置表单会自动保存并应用更改。使用独立的模型管理页时，先启用 Agent，再在弹窗中点击**保存**。启用 Agent 且配置生效后，发 `/ask 你好` 测试。

在 `models[].input_modalities` 中列出模型接受的媒体类型：`image`、`file`、`video`、`audio`。文本默认支持。例如，能看图的模型填 `["image"]`，纯文本模型填 `[]`。Agent 加载配置时自动将 `image_input` 的 `true`、`false` 分别转换为这两个列表；已有新列表时保留新列表。

`llm.Generate` 和 `agent.Run` 目前只处理图片附件。只有消息角色为 `user` 且模型声明支持 `image` 时，Agent 才直接传图；其他情况下由 `image_caption_model` 转述图片。缺少可用的转述模型时，或传入非图片附件时，调用返回 `errcode.FailedPrecondition`。

### 示例：接入 OpenAI 兼容服务

假设服务商提供的接口地址是 `https://llm.example.com/v1`，模型 ID 是 `example-chat`。实际配置时替换成服务商提供的值。

1. 在 **Providers** 添加 OpenAI 模板。**Name** 填 `example-provider`，**Protocol** 选 `openai-compatible`，**Base URL** 填接口地址，**API key** 填服务商发放的密钥。
2. 在 **Models** 添加模型。**Name** 填 `example-chat-local`，**Provider** 选 `example-provider`，**Model ID** 填 `example-chat`，**Model type** 选 `chat`。
3. 把 **Chat model** 设为 `example-chat-local`。配置生效且 Agent 已启用后，在聊天里发送 `/ask 用一句话解释什么是待办清单`。

## 怎么触发

| 方式 | 说明 |
| --- | --- |
| `/ask <内容>` | 任何时候都可以用 |
| 自由对话 | 不用命令，直接说话。在哪些情况下回应由 **Free conversation triggers** 决定：私聊、被 @、回复机器人 |
| 唤醒词 | 消息里出现 **Wake words** 里的词时回应 |

群里建议只在被 @ 或出现唤醒词时回应，否则机器人会接每一句话。

## 聊天中的命令

| 命令 | 谁能用 | 作用 |
| --- | --- | --- |
| `/ask <内容>` | 所有人 | 提问 |
| `/new`（别名 `/reset`） | 共享群会话仅限机器人管理员，个人会话由本人操作 | 清空对话记录和压缩检查点 |
| `/compact [保留重点]` | 共享群会话仅限机器人管理员，个人会话由本人操作 | 手动压缩上下文，例如 `/compact 保留文件路径` |
| `/agent on`、`/agent off` | 管理员 | 开关自由对话 |
| `/persona [名字]` | 管理员 | 查看或切换人格 |
| `/provider [名字]` | 管理员 | 查看或切换模型 |
| `/profile [名字]` | 管理员 | 查看或切换当前会话的配置文件 |

使用 `/compact` 前，将当前聊天模型的 `context_window` 设为大于最大输出 Token 数的值，默认值 `0` 会触发配置错误。`summary` 模式可指定保留重点；`truncate` 模式不接受保留重点，直接发送 `/compact`。

群聊默认共享会话（`member_sessions: false`）。群主或群管理员也需要机器人管理员权限才能重置或压缩共享会话。私聊和按成员分开的群聊中，每个人都可以操作自己的会话。

## 常用配置项

| 配置项 | 含义 |
| --- | --- |
| Chat model | 聊天用的模型 |
| Fallback chat models | 主模型出错时依次尝试的备用模型 |
| Personas、Default persona | 人格，即给模型的角色设定 |
| History entries | 每次带上多少条历史消息 |
| Separate group conversations by member | 群里每个人各自一段对话，还是全群共用一段 |
| Image caption model | 用户发图片时用哪个模型看图 |
| MCP servers | 接入外部的 MCP 工具服务 |
| Skills directory | 技能文件所在的目录 |
| Plugins allowed to generate text | 哪些插件可以调用模型，缺省全部允许 |

模型、人格、触发方式可以按[配置文件](../advanced/profiles.md)设置，让不同的群用不同的模型和人格。

## 工具调用与确认

模型除了插件和 MCP 工具，还可以调用当前 Adapter 实例声明的动作，例如查询群资料。开启工具搜索时，Agent 先看到名称和简短说明，命中后再加载完整参数。下一轮按同一会话、账号和 Profile 的有效历史恢复工具和已查看的消息格式；切换目标时重新发现，`/new` 清空工作集。

**平台动作缺省允许**，包括禁言、退群、账号查询和未说明副作用的动作。机器人在平台有管理权限，不代表发起请求的人有管理权限。启用 Agent 前，在 WebUI「配置文件 → 工具」按平台、动作和版本把不应执行的动作改为**拒绝**，把需要人工核对的动作改为**确认**。无法向可信用户发确认的后台任务不会执行确认项。Core 仍检查实例、会话与父调用限制，平台检查仍然生效。

需要发送卡片或平台原生表情时，模型通过 `GetMessageFormat` 查看格式及版本，再把 `type`、`version`、`payload` 交给 `SendMessage`。每种格式不需要单独的发送工具。

## 记忆

Agent 可以记住跨对话的信息（比如用户的偏好）。记忆内容可以在 Agent 的页面里查看和修改。

## 不用 Agent

Agent 可以停用或卸载，不影响其他功能。此时插件调用大模型会失败。也可以换成社区制作的其他 Agent 组件。
