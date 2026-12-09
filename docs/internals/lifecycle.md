---
title: 组件的启动与更新
description: 组件从启动到停止经过的阶段，更新失败时如何恢复。
---

import UpdateFlow from "@site/static/img/diagrams/update-flow.svg";

## 启动的顺序

Core 启动独立进程插件时依次进行准备、提交和激活：

| 阶段 | Core 与插件的工作 | 插件回调 |
| --- | --- | --- |
| 准备 | 建立连接，下发配置与数据库描述，加载配置、应用迁移，校验整份路由登记 | `New`、`OnConfigLoad`、迁移、`OnStart` |
| 提交 | 持久化准备结果，把候选代次设为 Active | |
| 激活 | 执行就绪检查，确认后开放业务调用 | `OnReady`、`OnActivated` |

准备失败时丢弃候选；更新场景继续使用原代次和原数据库。提交后若 `OnReady` 失败，新代次保持 Active 并进入 Degraded，Core 可重启该代次。需要调用 Core 的后台工作放在 `OnActivated`，此时 Handler 也可能已经运行。

## 停止的顺序

| 步骤 | 做什么 |
| --- | --- |
| 1 | Core 不再把新消息交给这个插件 |
| 2 | 等正在执行的 Handler 结束，最多几秒 |
| 3 | 取消并等待 `OnActivated`；空闲停止先执行 `OnSleep`，再执行 `OnStop` |
| 4 | 插件进程退出 |

整个过程有时间上限（缺省 10 秒），超时后进程被强制结束。

## 崩溃恢复

插件进程意外退出时，Core 自动重启它。5 分钟内连续退出 3 次，Core 认为它有问题，停用它，并在日志和管理界面里报告。修好之后手动启用。

Handler 里的 panic 不会让进程退出：框架会接住它，记录错误，这一次调用失败，插件继续运行。

## 更新失败如何恢复

代次（generation）保存组件的程序、配置和数据库状态。

更新插件时，Core 在数据库副本上准备新版本：

<div className="doc-diagram-scroll"><UpdateFlow className="doc-diagram" /></div>

需要重启的配置应用使用同样的准备和提交流程。仅包含热更新字段时，在当前进程中校验并应用配置。

手动回退用 `alonabot rollback <ID> <代次ID>`，在 WebUI 中查看保留的代次 ID。确认执行后，Core 从目标代次建立一个新代次和独立数据库副本，恢复对应的程序、配置与数据库；目标之后产生的数据会丢失。

这个保护只覆盖框架管理的数据库。插件自己写的文件、外部的数据库，更新失败时不会被恢复。

开发时（`alonabot run` 运行的工程）没有这套机制：只有一个数据库文件，每次重启直接用它。

## 配置什么时候生效

已运行的插件通过 WebUI 应用待生效配置。全部变更字段为 `hot` 时，SDK 调用 `OnConfigChanged`，成功后发布新配置快照；在途 Handler 继续使用进入时的快照。需重启的变更在候选代次提交时生效。见[热更新配置](../tutorial/config.md#热更新配置)。

[按会话设置](../advanced/profiles.md)的值从下一次调用开始生效。

## 空闲时退出

开启[节省内存](../usage/settings.md#节省内存)后，符合策略的已安装 Plugin 和 Agent 可空闲停止。Core 按需恢复原代次，例如收到命令、事件、服务、工具、到期任务或 HTTP 请求时。恢复时复用当前数据库并跳过迁移，再次执行 `OnStart`、`OnReady` 和 `OnActivated`。

`sleep_capable` 缺省为 `true`；需要常驻的插件可在组件声明中设为 `false`。自动策略下，HTTP、Hook、Raw、PubSub 订阅和持续事件路由会使组件常驻。
