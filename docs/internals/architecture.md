---
title: Core 架构与组件模型
description: Core 与各类组件如何协作、进程隔离与同进程模式的边界，以及信任模型。
---

import ArchitectureDiagram from "@site/static/img/diagrams/architecture.svg";

Core（`alonabot` 主程序）是 AlonaBot 唯一的宿主与路由中心。平台接入、业务功能、AI 对话和管理界面都被拆分为独立组件，按需安装与替换，只通过同一套组件协议与 Core 通信。

## 组件与角色

<div className="doc-diagram-scroll"><ArchitectureDiagram className="doc-diagram" /></div>

| 角色 | 职责 | 进程模型 | 官方组件示例 |
| --- | --- | --- | --- |
| **Core** | 启停组件、身份与权限边界、事件路由与反压、出站与归档、媒体托管、配置与代次、定时任务、可观测性与管理 API | 单一宿主进程 | `AlonaBot` |
| **Adapter** | 把一个聊天平台的多个实例（机器人账号）接入 Core，上报事件、执行发送与平台动作 | 每个 Adapter 组件一个独立进程，内部承载该平台全部实例 | `alonabot-adapter-telegram`、`alonabot-adapter-onebot11`、`alonabot-adapter-qq` |
| **插件（Plugin）** | 登记命令、事件、Hook、RPC 服务、定时任务、工具与 HTTP 页面 | 每个插件一个独立进程（支持空闲休眠） | `alonabot-plugin-builtin`、社区插件 |
| **Agent** | 提供多模型对话、工具循环、主动轮次、记忆、MCP、Skills 与跨插件模型调用（`@agent`） | 与插件相同的独立进程模型 | `alonabot-agent` |
| **WebUI** | 浏览器管理界面，通过 Core 管理 API 与实时流（SSE）管理整套系统 | 静态资源由 Core 托管，可附带可选后台进程 | `alonabot-webui` |

此外，HTML 渲染由独立的外部渲染服务承担：Core 只保存 `render` 开关、端点与访问凭证，组件通过 [`sdk/render`](../advanced/render.md) 向 Core 读取当前配置并直连渲染后端。

## 为什么采用独立进程隔离

原生组件缺省以独立进程启动，由 Core 托管生命周期：

- **故障隔离**：单个插件崩溃不会拖垮 Core 或其他插件；Handler 内的 `panic` 会被 SDK 捕获，进程级异常退出则由 Core 自动重启。
- **依赖独立**：不同插件或 Adapter 可以使用同一第三方库的不同版本，也可以用其他语言实现协议 3.0。
- **独立更新与回滚**：升级单个组件时无需停机其他组件；受管数据库在候选代次副本上完成迁移，提交前失败可无损回退。
- **空闲即休眠**：可休眠组件在无业务时自动退出释放内存，请求或定时任务到达时由 Core 按需唤醒。
- **清晰归因**：内存占用、日志归属与调用追踪按组件与进程边界拆分，排查问题更直接。

## 同进程模式与独立 Bot

除原生独立进程外，AlonaBot 提供两种嵌入式运行方式：

| 入口 | 运行形态 | 适用场景 |
| --- | --- | --- |
| `alonabot run` | 开发中的插件或 Adapter 仍作为独立进程启动，可开启终端对话 | 日常开发与热重载调试 |
| `embedded.New()` / `plugintest` | **同进程模式**：代码登记的组件与 Core 运行在同一 Go 进程内；但数据目录中已安装的原生组件仍保持独立进程 | 将机器人嵌入现有 Go 应用、编写自动化集成测试 |
| `adapter.NewBot` | **独立 Bot**：直接在宿主进程内运行单个 Adapter 实例，不依赖完整数据目录 | 轻量单平台脚本或自定义宿主 |

具体用法见 [嵌入与独立运行](../tutorial/embedded.md) 与 [独立运行 Adapter](../tutorial/standalone-adapter.md)。

## 信任与安全边界

Core 明确划分四层信任边界，所有安全检查均在 Core 内完成：

1. **原生组件是受信任代码**：插件、Adapter 和 Agent 作为本地可执行程序与 Core 同系统用户运行，进程隔离用于缩小故障半径，而不是安全沙箱。只安装来自可信来源的组件。
2. **插件 Web 页面不受信任**：插件注册的网页在浏览器沙箱 iframe 中渲染，无法读取 WebUI 的管理登录凭证。
3. **Adapter 上报的身份与平台用户不受信任**：Adapter 提交入站事件后，Core 会核对实例归属并重建事件 ID、来源与平台权限；谁是机器人管理员只看 Core 配置，不采信群主/群管或 Adapter 自报字段。
4. **管理凭证与聊天管理员分离**：登录 WebUI 与调用管理 API 使用管理 token（或管理员会话）；聊天里的机器人管理员由 `admins` 列表决定，二者互不替代。

## 深入阅读

- 想看一条命令从入站、权限、唤醒到出站回执的完整动画与规则，继续阅读 [事件路由、反压与消息出站](routing-and-delivery.md)。
- 想了解热更新配置、候选代次与休眠水合，阅读 [生命周期、休眠唤醒与代次更新](lifecycle.md)。
- 想了解四库数据布局与 Profile 解析链，阅读 [状态归属、存储与配置解析](storage-and-state.md)。
