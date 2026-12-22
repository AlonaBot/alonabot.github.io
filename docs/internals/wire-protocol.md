---
title: 通信协议与内置服务
description: Core 与组件进程之间的组件协议 3.0 传输、帧结构、多路复用、受控重入与 Core 内置服务总览。
---

import WireProtocolFlow from "@site/src/components/WireProtocolFlow";
import WireFrame from "@site/static/img/diagrams/wire-frame.svg";

使用官方 Go SDK 开发插件或 Adapter 时，协议细节已被自动封装。若你计划用其他语言实现组件，或需要排查握手、超时与取消问题，可以参考本页。

## 交互全景

<WireProtocolFlow />

## 传输通道与认证

Core 启动组件进程后，双方通过以下两种传输之一建立 **Wire Session**（认证连接）：

| 方式 | 说明 |
| --- | --- |
| **本机 TCP（缺省）** | Core 在本机环回地址监听随机端口，组件进程主动连接 |
| **标准输入输出（stdio）** | 组件的 `stdin` 与 `stdout` 专用于传输协议帧 |

因为协议可能复用 `stdout`，**组件严禁向 `stdout` 打印任何非协议输出**（例如 `fmt.Println`），所有日志必须输出到 `stderr`（Go SDK 的默认 `slog` 已处理）。

每个组件进程在启动时会收到一次性随机启动凭证，连接建立后的第一帧必须在 `HELLO` 中出示该凭证；Core 校验通过后才会下发配置与数据库描述。

## 帧结构与限制

<div className="doc-diagram-scroll"><WireFrame className="doc-diagram" /></div>

每一帧由 **4 字节无符号大端长度** 与随后的 **Protobuf `Envelope`** 组成：

- 长度仅计算 `Envelope` 字节数，不包含长度字段自身，单帧上限 **4 MiB**。
- 收到长度为 `0`、超过上限或无法解码的帧时，连接立即断开。

### 帧类型

| 帧类型 | 方向 | 作用 |
| --- | --- | --- |
| `HELLO` / `HELLO_ACK` | 组件 → Core / Core → 组件 | 凭证校验、协议主次版本与能力协商、下发配置与数据库描述 |
| `REGISTER` | 组件 → Core | 组件上报命令、事件、RPC、流式 RPC、工具、Hook 及 HTTP 路由声明 |
| `PREPARED` | Core → 组件 | Core 确认准备结果并持久化候选状态 |
| `ACTIVATE` / `ACTIVATED` | Core → 组件 / 组件 → Core | 提交代次后请求激活；组件完成 `OnReady` 后确认开放业务调用 |
| `REQUEST` / `RESPONSE` | 双向 | 一次 RPC / Handler / 内置服务调用及其结果（含流式块与终态响应） |
| `CANCEL` | 双向 | 请求取消一次尚未结束的调用 |
| `EVENT` | 双向 | 不需要回复的单向通知（如事件广播、适配器入站批次） |
| `STOPPING` | Core → 组件 | 通知组件进入排空与优雅停机流程 |
| `SESSION_ERROR` | 双向 | 报告无法继续维护当前 Session 的致命错误 |

## 多路复用、受控重入与截止时间

Core 调用组件 Handler、以及组件在 Handler 中反向调用 Core 服务（发消息、查配置、调 RPC），共用同一条 Wire Session 上的 `REQUEST` / `RESPONSE`：

- **双向多路复用**：每次调用由 `（Session、发起方向、call_id）` 唯一标识，多个调用并发进行且允许乱序返回。
- **受控重入（Controlled Reentrancy）**：组件在执行 Handler 期间反向请求 Core 时，会自动携带 `parent_call_id` 与 `trace_id`，使 Core 能够继承调用链身份、权限与会话上下文。
- **截止时间单调收敛**：每个 `REQUEST` 携带绝对 `deadline`。派生子调用的截止时间**不能晚于父调用**；请求延续（`Continue`）则按 Core 授予的延续窗口重新计算超时，避免 `core.wait` 被原 Handler 的短超时截断。
- **预算准入**：同一 Session 上同时在途的调用数与总字节数有明确上限，超限时新调用立即失败，不排队堆积。

## 取消、超时与副作用语义

- `CANCEL` 表示「请求对方停下来」，不保证对方尚未完成；超时只代表未在截止时间内收到响应。
- 因此**协议层绝不自动重试有副作用的调用**（例如发送消息、调用外部工具）。SDK 会将 `CANCELLED`、`DEADLINE_EXCEEDED` 或回执中的 `SendUnknown` 交回业务代码，由开发者决定是否幂等重试或提示用户。

## 版本与能力协商

AlonaBot 当前使用组件协议 **3.0**：

- Core 在安装、启动与回滚前即检查进程组件的协议主版本与必需能力；插件、Adapter、Agent 以及带后台进程的 WebUI 均须匹配主版本 3（纯静态 WebUI 仅受管理 API 版本约束）。
- 握手时双方交换主次版本与能力位：主版本不同直接拒绝并返回 `FAILED_PRECONDITION: protocol major version mismatch`；主版本相同、次版本不同时按较低次版本协商兼容运行。

## Core 内置服务总览

所有 Go SDK 客户端底层均通过 Wire Session 调用 Core 暴露的 `core.*` 内置服务：

| 分组 | 代表能力 | 对应 Go SDK |
| --- | --- | --- |
| 消息与发送 | 发送、编辑、撤回、格式描述、回复配置 | `c.Reply` / `c.Send` / `c.Stream` / `sdk/send` / `sdk/message` |
| 媒体与渲染 | 上传/下载媒体、签发 Grant、读取渲染服务设置 | `sdk/media`、`sdk/render` |
| 归档与历史 | 查询消息归档、触发平台补拉、清空上下文 | `sdk/history`、`sdk/conversation` |
| 服务、广播与工具 | 跨插件 RPC 与流式 RPC、发现、PubSub、工具列举/调用/策略/确认 | `sdk/rpc`、`sdk/pubsub`、`sdk/tool` |
| 延续与调度 | 请求延续、等待下一条消息、动态定时任务 | `c.Continue` / `c.Wait`、`sdk/task` |
| 组件与配置 | 查询已安装组件、安装组件、配置与 Profile 读取 | `sdk/packages`、`sdk/config` |
