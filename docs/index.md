---
slug: /
title: 概述
description: 部署机器人、开发 Go 插件、接入平台与 AI，以及理解 AlonaBot Core 架构。
---

AlonaBot 是轻量级、跨平台的 Go 聊天机器人框架。通过独立组件接入聊天平台、扩展业务和 AI 能力。

本站适用于 AlonaBot `v0.6.0`，按角色拆分为四个顶栏入口与插件商店。

## 按角色开始

| 顶栏入口 | 适合你做什么 | 起点 |
| --- | --- | --- |
| **部署与使用** | 安装 Core、连接 Telegram / QQ、配置 AI Agent、多群 Profile 与系统设置 | [安装指南](usage/install.md) → [接入 Telegram](platforms/telegram.md) |
| **开发指南** | 编写 Go 插件、定义 AI 工具与 Hook、开发自定义平台 Adapter | [快速上手](quick-start.md) → [命令与参数](tutorial/commands.md) |
| **核心原理** | 理解多进程架构、消息路由与反压、休眠/代次更新、存储与执行安全 | [架构总览](internals/architecture.md) → [功能索引](internals/status.md) |
| **参考** | 查询 CLI 命令、Admin HTTP API、配置 Schema、事件结构与术语表 | [CLI 参考](reference/cli.md) · [Admin API](reference/admin-api.md) |

## 核心特性

- **独立进程**：组件分别运行，Core 管理启动、停止、健康检查与代次更新。
- **按需组合**：插件、Adapter、Agent 和 WebUI 独立安装与替换。
- **低资源占用**：停用组件释放进程，支持休眠的插件空闲时退出、按需唤醒。
- **分层 Go SDK**：命令、消息、配置与存储、插件 RPC、AI 工具、Agent SDK 与真实 Core 测试。
- **集中管理**：WebUI、CLI 与 Admin API 统一管理账号、模型、Profile、权限与日志。
