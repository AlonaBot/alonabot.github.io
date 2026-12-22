---
title: 功能索引
description: 按插件开发、AI 扩展、Adapter、运维部署与核心原理快速定位 AlonaBot 文档。
---

## 插件基础与进阶开发

| 功能 | 文档 |
| --- | --- |
| 命令、参数绑定与动态菜单 | [命令与参数](../tutorial/commands.md) |
| 文本、引用、编辑、撤回与群管理 | [回复消息](../tutorial/messages.md)、[消息操作与群管理](../advanced/messaging.md) |
| 媒体上传下载、流式回复与按钮 | [媒体与流式回复](../advanced/media.md)、[交互按钮](../advanced/buttons.md) |
| HTML / Markdown / 模板转图片 | [HTML 渲染](../advanced/render.md) |
| 配置绑定、热更新、动态字段与 Profile 覆盖 | [配置基础](../tutorial/config.md)、[高级配置与动态选项](../advanced/config.md) |
| SQLite / KV 与 GORM 持久化 | [存储基础](../tutorial/storage.md)、[使用 GORM](../advanced/gorm.md) |
| 多轮对话、定时任务、消息匹配与国际化 | [多轮对话](../tutorial/conversation.md)、[定时任务](../advanced/schedule.md)、[消息匹配](../advanced/matching.md)、[国际化](../advanced/i18n.md) |
| 网页挂载、HTTP 代理与打包发布 | [网页与 HTTP](../advanced/http.md)、[子插件](../advanced/subplugins.md)、[打包与发布](../advanced/publish.md) |
| 单元测试、真实 Core 测试与 `sdk/debug` | [测试基础](../tutorial/testing.md)、[进阶测试与调试](../advanced/testing.md) |
| 同进程嵌入与独立运行 | [嵌入 Core](../tutorial/embedded.md)、[独立运行 Adapter](../tutorial/standalone-adapter.md) |

## 插件协作与生命周期

| 功能 | 文档 |
| --- | --- |
| 插件间 RPC、流式 RPC 与 PubSub 广播 | [插件间通信](../advanced/services.md) |
| 对话历史查询与自定义归档 | [消息历史与归档](../advanced/history.md) |
| 包索引、安装与自更新管理 | [包管理](../advanced/packages.md) |
| 生命周期回调与消息拦截 Hook | [生命周期与消息 Hook](../advanced/hooks.md) |

## AI 与 Agent 开发

| 功能 | 文档 |
| --- | --- |
| 为 Agent 注册可执行工具与确认策略 | [定义 AI 工具](../advanced/tools.md) |
| 在插件中直接调用模型与向量嵌入 | [调用大模型](../advanced/llm.md) |
| 拦截模型请求、工具调用与 Agent 轮次 | [AI 与工具 Hook](../advanced/agent-hooks.md) |
| 编写自定义 Agent、工具循环与上下文 | [Agent SDK](../advanced/agent-sdk.md) |
| Agent 长期目标与计划跟踪 | [Agent 目标管理](../advanced/agent-goals.md) |

## Adapter 与平台接入

| 功能 | 文档 |
| --- | --- |
| Adapter 框架、实例生命周期与事件上报 | [Adapter 框架与实例](../develop/adapter.md) |
| 消息收发、编辑撤回、流式与媒体 | [消息、流式与媒体](../develop/adapter-messaging.md) |
| 扩展动作、群管理、Webhook 与配置页 | [扩展动作、群管与配置页](../develop/adapter-extensions.md)、[HTTP、Webhook 与健康检查](../develop/adapter-http.md) |
| 平台开发规范与内置平台 SDK | [Adapter 编写规范](../develop/rules.md)、[OneBot 11 SDK](../platforms/onebot11-sdk.md)、[Telegram SDK](../platforms/telegram-sdk.md) |

## 部署、运维与参考

- **部署与使用**：[安装](../usage/install.md) · [系统设置](../usage/settings.md) · [实例与组件管理](../usage/manage.md) · [按会话配置文件（Profile）](../usage/profiles.md) · [WebUI 控制台](../usage/webui.md) · [AI 对话（Agent）](../usage/agent.md)
- **参考**：[CLI 参考](../reference/cli.md) · [Admin HTTP API](../reference/admin-api.md) · [配置 Schema](../reference/config-schema.md) · [事件参考](../reference/events.md) · [领域术语表](../reference/glossary.md)

## Core 核心原理

- [Core 架构与组件模型](architecture.md)
- [事件路由、反压与消息出站](routing-and-delivery.md)
- [生命周期、休眠唤醒与代次更新](lifecycle.md)
- [状态归属、存储与配置解析](storage-and-state.md)
- [执行治理、工具确认与可观测性](execution-and-safety.md)
- [通信协议与内置服务](wire-protocol.md)
