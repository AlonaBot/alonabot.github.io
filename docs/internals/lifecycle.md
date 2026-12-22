---
title: 生命周期、休眠唤醒与代次更新
description: 组件从准备、提交到激活的阶段契约，热更新修订号与候选代次的区别，以及空闲休眠与休眠水合机制。
---

import LifecycleGenerations from "@site/src/components/LifecycleGenerations";
import UpdateFlow from "@site/static/img/diagrams/update-flow.svg";

Core 用两套正交机制保障线上变更安全与内存可控：**配置修订号**（Revision）负责热更新配置，**代次**（Generation）负责程序、初始配置与受管数据库的原子切换，而**休眠水合**（Suspended Hydration）让低频组件在不丢路由的前提下彻底释放内存。

## 演进全景

<LifecycleGenerations />

## 启动三阶段与回调顺序

Core 启动独立进程组件时，依次经过**准备 → 提交 → 激活**三个阶段：

| 阶段 | Core 与组件完成的工作 | 组件回调 | 失败语义 |
| --- | --- | --- | --- |
| **准备（Prepare）** | 建立认证 Wire Session，下发生效配置与数据库描述；组件加载配置、执行受管 SQLite 迁移、校验整份路由登记 | `New` → `OnConfigLoad` → 迁移 → `OnStart` | 丢弃候选代次与数据库副本；更新场景立即恢复原代次，原数据零污染 |
| **提交（Commit）** | 持久化路由快照与准备结果，将候选代次标记为 `Active` 并结束 Journal 事务 | — | 未提交前崩溃由下次启动按 Journal 自动清理 |
| **激活（Activate）** | 执行就绪检查，确认后开放命令、事件、RPC 与 HTTP 业务流量 | `OnReady` → `OnActivated` | `OnReady` 失败时新代次保持 `Active` 但进入 `Degraded`，可由 Core 重启或手动回滚 |

- `OnStart` 与 `OnReady` 期间尚未开放业务调用，不要在其中发送消息或调用依赖激活态的 Core 服务；需要调用 Core 或常驻后台循环的工作放在 `OnActivated`。
- `OnActivated` 触发后，Handler 可能并发进入；停止组件时，Core 先取消 `OnActivated` 的 `ctx` 并等待退出。

## 停止与崩溃恢复

优雅停止组件按固定四步进行（整体超时缺省 10 秒，超时强制终止进程）：

1. Core 停止向该组件派发任何新消息、RPC 或任务。
2. 等待正在执行的在途 Handler 结束。
3. 取消并等待 `OnActivated` 退出；若是空闲休眠触发，先执行 `OnSleep`，再执行 `OnStop`。
4. 进程退出，Wire Session 关闭。

**故障保护规则**：

- Handler 内发生 `panic` 时，SDK 捕获并记录错误，本次调用返回失败，进程继续存活。
- 进程意外退出时，Core 自动拉起重试；**5 分钟内连续异常退出 3 次**，Core 判定组件故障并将其停用，避免无限崩溃循环，同时在日志与 WebUI 中告警。

## 热更新修订号 vs 候选代次更新

配置修改与版本升级在 Core 中走两条不同路径：

| 场景 | 是否新建代次 | 是否重启进程 | 生效语义 |
| --- | --- | --- | --- |
| 仅修改标记为 `hot` 的配置项 | **否**（推进配置修订号 `Revision`） | 否 | 调用 `OnConfigChanged` 校验通过后发布新快照；在途 Handler 仍读取进入时的旧快照 |
| 更新安装包、显式重载或修改非 `hot` 配置项 | **是**（创建候选代次 `Candidate`） | 是 | 复制受管数据库并在副本上准备，提交后成为新 `Active` 代次 |
| 修改 Profile（按会话/实例覆盖） | 否 | 否 | 立即生效于下一次调用 |

### 候选更新与 Journal 崩溃恢复

<div className="doc-diagram-scroll"><UpdateFlow className="doc-diagram" /></div>

执行候选更新或需重启的配置应用时，Core 会先在 `state.sqlite` 写入一条 **Journal** 记录，登记候选代次的身份、阶段与副本路径：

- **提交前失败**：直接删除候选数据库副本并重新拉起旧代次，原数据库一字节未动。
- **更新中途 Core 崩溃**：下次 Core 启动时读取未完成的 Journal，自动清理残留副本或恢复一致性，不会留下孤儿文件或损坏状态。
- **手动回滚**：使用 `alonabot plugin rollback <ID> <代次ID>`（可在 WebUI 查看保留代次）时，Core 以目标代次的程序、**代次初始配置**与受管数据库副本建立一个新代次。目标代次之后写入受管库的数据不会保留。
- **保护边界**：代次备份与回滚**只覆盖受管 SQLite 数据库**；插件写入 `plugin_data/<ID>/` 的自管文件或外部数据库不受代次保护。开发模式（`alonabot run`）直接使用单一数据库文件，不启用代次副本机制。

## 空闲休眠与休眠水合（Suspended Hydration）

开启[节省内存](../usage/settings.md#节省内存)后，符合条件的已安装 Plugin 和 Agent 会在空闲超时后自动进入 `SUSPENDED` 状态并退出进程释放内存：

- **休眠水合**：组件休眠期间，Core 继续持有其已提交的路由快照、翻译文案、动态操作目录与定时任务触发器；**即使 Core 自身重启**，校验安装包与路由快照无误后也会直接恢复这些元数据，保持组件 `SUSPENDED` 而非启动全部进程。
- **按需唤醒**：当命令、事件、RPC、工具调用、到期定时任务或 HTTP 请求命中该组件时，Waker 复用当前代次的受管数据库拉起进程（跳过迁移），依次运行 `OnStart`、`OnReady`、`OnActivated`；醒来后复核代次、路由与权限，再投递请求。
- **常驻条件**：组件清单中 `sleep_capable` 缺省为 `true`，需要常驻时设为 `false`。在自动策略下，注册了 HTTP 路由、入站/出站 Hook、Raw 监听、PubSub 订阅或持续事件路由的组件会自动保持常驻。
