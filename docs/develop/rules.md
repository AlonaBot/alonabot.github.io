---
title: 插件规范
description: 发布插件前要对照的要求。
---

插件发布前，检查资源使用、数据存储、日志与生命周期。官方插件遵循相同规范。

## 少占内存

每个启用的插件是一个一直运行的程序。机器人主人可能装几十个插件，跑在小内存的机器上。

- **只导入用得到的包**。标准库能做的不引入第三方库，HTTP 用 `net/http`。
- **不要内嵌大模型厂商的 SDK**。用 [`sdk/ai/llm`](../advanced/llm.md) 通过 Agent 调用。
- **启动时不做重活**。包级变量和 `init` 函数里不加载大文件、不建连接，放到生命周期回调或第一次用到时再做。
- **内存里的缓存要有上限**。大的数据放数据库或文件，不要整个读进内存。
- **数据库优先用 `sdk/sqlitedb`**。它比 `sdk/gormdb` 少占约 1.5 MiB 内存。
- **SDK 按功能分包**。根包 `sdk` 提供插件对象、Handler 上下文和注册方法；未导入的子包不会链接进程序。v0.7.0 公开子包如下：
  - 基础与运行时：`sdk/component`、`sdk/config`、`sdk/errcode`、`sdk/i18n`、`sdk/options`、`sdk/packages`、`sdk/debug`
  - 消息、路由与交互：`sdk/message`、`sdk/event`、`sdk/send`、`sdk/rule`、`sdk/permission`、`sdk/permission/caller`、`sdk/permission/request`、`sdk/button`、`sdk/command`、`sdk/command/menu`、`sdk/media`、`sdk/render`
  - 协作、定时与页面：`sdk/rpc`、`sdk/pubsub`、`sdk/task`、`sdk/web`
  - 存储与对话：`sdk/sqlitedb`、`sdk/gormdb`、`sdk/kv`、`sdk/conversation`
  - 大模型与 Agent：`sdk/ai`、`sdk/ai/llm`、`sdk/ai/embed`、`sdk/ai/rerank`、`sdk/ai/speech`、`sdk/ai/decide`、`sdk/agent`、`sdk/agent/turn`、`sdk/agent/hook`、`sdk/agent/hook/compact`、`sdk/tool`、`sdk/visible`
  - 平台接入：`sdk/platform`、`sdk/adapter`、`sdk/adapter/format`、`sdk/action`

## 休眠

机器人主人开启空闲休眠后，一段时间没被用到的插件会退出；有命令、事件、服务调用、HTTP 请求或定时任务到期时，框架再自动启动它。插件缺省允许休眠（`plugin.yaml` 的 `sleep_capable` 缺省为 `true`）。

- 插件依赖内存里的状态，或有不经 Handler 的后台活动（自己开的协程、长连接）时，在 `plugin.yaml` 中显式关闭休眠以保持常驻：

```yaml title="plugin.yaml"
id: alonabot-plugin-watcher
role: plugin
sleep_capable: false
```

- 允许休眠的插件要能在重启后接着工作：需要保留的状态放数据库或键值存储。
- 定时任务到期会唤醒插件，不需要为了定时任务常驻。

## 数据

- 业务数据放[框架管理的数据库](../tutorial/storage.md)，更新失败时能自动恢复。
- 已发布的数据库迁移保持不变，结构变更通过追加迁移完成。
- 不要读写其他插件的文件或数据库。需要对方的数据就用[服务](../advanced/services.md)调用它。
- 用到外部数据库（MySQL 等）时，连接信息做成密钥类型的配置项，并在 `plugin.yaml` 中声明 `prepare_effects: external`，告知机器人主人外部数据不在框架的回滚保护范围内：

```yaml title="plugin.yaml"
id: alonabot-plugin-analytics
role: plugin
prepare_effects: external
```

## 日志

- 在处理函数及其派生协程中使用 `slog.Info` 等标准库函数，见[日志](../tutorial/messages.md#日志)。
- **不要往标准输出写任何内容**（`fmt.Println`、`print`）。标准输出被框架占用，往里写会让插件出错。
- 日志用英文。
- 不记录密钥、token、完整的配置、带密码的连接地址。
- 插件自己的数据损坏、无法继续运行时，使用 `sdk.LevelCritical` 记录 CRITICAL 级别日志，提醒机器人主人立即处理：

```go
package component

import (
	"context"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func reportCorruption(ctx context.Context, err error) {
	slog.Log(ctx, sdk.LevelCritical, "component data is corrupt", "error", err)
}
```

## 文字

- 给用户看的文字放 `i18n/`，至少提供 `en-US.json`，见[多语言](../advanced/i18n.md)。
- 返回的 `error` 里的文字用英文。

## 启动和停止

- `OnStart` 用来校验配置和加载数据，期间打开的临时资源在回调返回前关闭。启动失败时 `OnStop` 可能不会执行。
- 需要由 `OnStop` 关闭的连接和文件，在 `OnActivated` 里打开。
- 后台协程在 `OnActivated` 里启动，它的 `ctx` 取消时退出。
- `New` 每次调用返回新的对象，不依赖包级变量。

## 调用

- 普通的 Handler 要在 30 秒内返回。需要更久时用[多轮对话](../tutorial/conversation.md)里的 `.Continue()`，或者[定时任务](../advanced/schedule.md)。
- **有副作用的操作失败后不要自动重试**。超时不代表对方没执行，重试可能导致发两条消息、扣两次款。
- 调用其他插件的服务或大模型时，处理对方不存在的情况。

## 广播

- 广播可能丢失。需要确认对方收到时用服务。
- 订阅的 Handler 里不要做耗时的事。

## 纯 Go

优先不用 CGO。纯 Go 的插件可以直接打出所有平台的安装包。确实需要 CGO 时，你要为声明支持的每个平台提供真正能运行的安装包。

## 入口文件与内部目录

根目录中唯一声明公开入口 `New()` 的 Go 文件按 `plugin.yaml` 的 `role` 固定命名，根包则保持体现组件语义的 Go 包名（避免嵌入式模式导入多个组件时包名冲突）：

| `role` | 根入口文件 | 推荐根包名示例 |
| --- | --- | --- |
| `plugin` | `plugin.go` | `builtin`、`websearch` |
| `agent` | `agent.go` | `agent` |
| `webui` | `webui.go` | `webui` |
| `adapter` | `adapter.go` | `telegram`、`onebot11`、`qq` |

组织内部代码时遵循扁平分层：

- **单一职责的轻量组件不建 `internal/`**：实现文件直接与入口文件平铺在根包，仅对外导出最小公开符号。
- **多职责或含持久化的组件在 `internal/` 下直接按领域或消息流向平铺子包**（如 `internal/store/`、`internal/stats/`、`internal/inbound/`），不建与组件或角色同名的单层包裹目录（如禁止 `internal/admin/`）。

## 命名

准备公开发布的组件，ID 按类型加前缀：

| 类型 | 前缀 |
| --- | --- |
| 插件 | `alonabot-plugin-` |
| Adapter | `alonabot-adapter-` |
| Agent | `alonabot-agent-` |
| WebUI | `alonabot-webui-` |

前缀后面用小写字母和数字，单词之间用一个连字符，不含下划线，整个 ID 不超过 64 个字符，例如 `alonabot-plugin-todo-list`。只在自己机器上用的组件可以不加前缀（ID 符合 `^[a-z][a-z0-9_-]{0,63}$` 即可），`alonabot init` 会给出提醒。

## 发布前

```sh
alonabot check
go test ./...
alonabot test
```

三个都通过，再[打包发布](../advanced/publish.md)。上传对应平台的归档。
