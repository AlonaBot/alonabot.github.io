---
title: 编写 Adapter
description: 把一个新的聊天平台接入 AlonaBot。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Adapter 负责和一个聊天平台通信：把平台上的消息转成统一格式交给 Core，把 Core 要发的消息发到平台上。

本页介绍工程创建、实例生命周期、事件上报、断线续传和启动检查；进阶发送、平台扩展与测试发布见文末[下一步](#下一步)。

## 创建工程

使用 Go 1.27.1 或更高版本。CLI、Adapter 和测试插件使用同一套组件协议 3 版本（下方以 `v0.6.0` 为例；如跟踪未打标签的提交，替换为对应的提交哈希）。在已有 Go module 之外创建工程：

```sh
go install github.com/AlonaBot/AlonaBot/cmd/alonabot@v0.6.0
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
go get github.com/AlonaBot/AlonaBot@v0.6.0
go mod tidy
```

| 路径 | 用途 |
| --- | --- |
| `adapter.go` | Adapter 代码 |
| `plugin.yaml` | 组件信息 |
| `adapter_config_schema.json` | 每个账号的设置项 |
| `go.mod` | Go module 与依赖 |

`--adapter-id demo` 指定平台标识。用户身份形如 `demo:alice`，聊天会话 SID 以账号实例名开头，例如 `one:private:alice`。

## Adapter 与 Instance 接口

使用 `adapter.New(namespace, Start)` 声明平台与账号启动函数，SDK 从 `Start` 的返回值推导实例类型。实例只需实现：

```go
type Instance interface {
	Account() adapter.Account
	Stop(context.Context) error
}
```

用 `Use` 组合接受 `*adapter.Registry[*instance]` 的注册函数；注册内容在 Wire Session 启动时冻结。Core 为每个账号独立调用 `Start(ctx *adapter.Context)`：`ctx` 的超时仅属于启动阶段，后台接收应使用独立上下文，在 `Stop` 中取消并等待退出。

| `adapter.Context` 成员 | 用途 |
| --- | --- |
| `ctx.Config()` | 读取 `adapter_config_schema.json` 声明的字段，支持 `Bind(&cfg)` 绑定结构体，见[结构体绑定](../advanced/config.md#bind) |
| `ctx.ConfigJSON` | 原始账号配置（含未声明的键）；与 `ctx.Config()` 一样可能包含凭据，不要写入日志 |
| `ctx.InstanceID` | 配置中的实例名，用于拼装会话 SID 与区分文件 |
| `ctx.Cursor` | 上次提交的接收游标字节切片，首次启动为空 |
| `ctx.DataDir` | 组件共享数据目录，多账号文件按 `InstanceID` 分开存放 |
| `ctx.Core` | 事件上报、游标持久化、故障上报与受权媒体读取服务 |

## 完整代码

下面的最小示例用定时器模拟入站消息，并实现 `SendText` 输出回复：

```go title="adapter.go"
package component

import (
	"context"
	"fmt"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

const Demo = adapter.Namespace("demo")

func New() adapter.Adapter[*instance] {
	return adapter.New(Demo, Start)
}

func Start(ctx *adapter.Context) (*instance, error) {
	var cfg struct {
		Name string `json:"name"`
	}
	if err := ctx.Config().Bind(&cfg); err != nil {
		return nil, err
	}

	receive, cancel := context.WithCancel(context.Background())
	i := &instance{id: ctx.InstanceID, name: cfg.Name, cancel: cancel, done: make(chan struct{})}
	go i.receive(receive, ctx)
	return i, nil
}

type instance struct {
	id, name string
	cancel   context.CancelFunc
	done     chan struct{}
	sequence atomic.Uint64
}

func (i *instance) receive(ctx context.Context, account *adapter.Context) {
	defer close(i.done)
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			id := fmt.Sprint(i.sequence.Add(1))
			chat := account.Chat("alice", message.ChatPrivate).Actor("alice", "Alice").At(now)
			incoming := adapter.MessageCreated(chat.Base(), message.CreatedPayload{
				PlatformMessageID: id,
				Chain:             message.Chain{message.Text("/hello")},
				ToMe:              true,
			})
			accepted, err := account.Emit(ctx, incoming)
			if err != nil {
				slog.Error("deliver failed", "error", err)
			} else if !accepted {
				slog.Warn("event dropped by Core", "platform_message_id", id)
			}
		}
	}
}

func (i *instance) Account() adapter.Account {
	return adapter.Account{ID: i.id, DisplayName: i.name}
}

func (i *instance) SendText(_ context.Context, to string, segment message.TextSegment) (*message.SendResult, *errcode.Error) {
	slog.Info("send", "to", to, "text", segment.Text)
	return adapter.Accepted(fmt.Sprint(i.sequence.Add(1))), nil
}

func (i *instance) Stop(ctx context.Context) error {
	i.cancel()
	select {
	case <-i.done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
```

账号设置与插件[配置项](../reference/config-schema.md)格式一致：

```json title="adapter_config_schema.json"
{
  "name": { "type": "string", "description": "Display name", "default": "Demo Bot" }
}
```

## 运行

Adapter 需要至少一个实例才会启动。在 `data/core_config.json` 中添加实例：

```json title="data/core_config.json"
{
  "adapters": {
    "demo": {
      "package": "alonabot-adapter-demo",
      "instances": { "one": {} }
    }
  }
}
```

在同级目录准备[快速上手](../quick-start.md)中的 `/hello` 插件（已有该工程时跳过 `init`），确认 SDK 版本一致后一起运行：

```sh
alonabot init ../alonabot-plugin-hello
go -C ../alonabot-plugin-hello get github.com/AlonaBot/AlonaBot@v0.6.0
go -C ../alonabot-plugin-hello mod tidy
alonabot run . ../alonabot-plugin-hello
```

每 10 秒日志出现一次 `private alice ← Hello AlonaBot`。调用链为：Adapter 交付 `/hello` → Core 路由到插件 → 插件回复 → Core 调用实例的 `SendText`。

连接 Core 的独立适配器进程可调用 `adapter.Run(demo.New())` 或 `adapter.New(Demo, Start).Run()`。宿主内直连 Bot 与同进程 Core 见[嵌入与独立运行](../tutorial/embedded.md)。

## 从第三方源码调试

修改第三方 Adapter 时，直接使用包含 `plugin.yaml` 的源码目录与业务插件一同热开发，无需加入官方仓库映射。下面以 `./qq-adapter` 与 `./my-plugin` 为例：

```sh
alonabot run ./qq-adapter ./my-plugin --data-dir ./qq-source-data --log-level debug
```

Core 启动后，在另一终端添加账号（将 `alonabot-adapter-qq` 替换为 `plugin.yaml` 中的实际 `id`）：

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
export ALONABOT_ADMIN_TOKEN="这次启动的管理 token"
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
$env:ALONABOT_ADMIN_TOKEN = "这次启动的管理 token"
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

</TabItem>
</Tabs>

保存任一工程的代码后，CLI 自动重新编译并重启对应组件。请使用独立数据目录：开发组件与已安装组件的 ID 或平台标识冲突时，Core 会拒绝启动。

## 上报事件与停止

### 上报事件：Emit 与 EmitBatch

收到平台消息后，用 `account.Chat(chatID, chatType).Actor(userID, displayName).At(ts)` 构造基础字段，再通过 `adapter.MessageCreated` 等辅助函数组装 `message.Event`。SDK 会补齐平台、账号、实例和 Actor 归属；不要从消息正文推断身份或权限。

| 方法 | 适用场景 | 游标行为 |
| --- | --- | --- |
| `Emit(ctx, ev, opts...)` | 单条事件 | 可选 `adapter.Cursor(next)`；省略则保留原游标 |
| `EmitBatch(ctx, events, opts...)` | 同一次平台更新包含多条有序事件 | 与会话、菜单成员状态在同一事务提交 |
| `SaveCursor(ctx, next)` | 仅推进或清空游标、无事件可上报 | 传入 `nil` 或空切片清空游标 |

### 停止：Stop

`Stop` 必须停止接收协程并等待其退出后再返回。`Stop` 返回后不可再调用 `Emit`、`EmitBatch` 或 `SaveCursor`（SDK 会返回 `errcode.FailedPrecondition`）。

## 断线续传

顺序编号的平台可在启动时从 `ctx.Cursor` 恢复位置，上报批次时附带 `adapter.Cursor(next)`，无事件更新用 `SaveCursor`，需要重置位置时显式传 `adapter.Cursor(nil)`：

```go
package component

import (
	"context"
	"strconv"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func loadOffset(raw []byte) int64 {
	if len(raw) == 0 {
		return 0
	}
	offset, err := strconv.ParseInt(string(raw), 10, 64)
	if err != nil {
		return 0
	}
	return offset
}

func deliverUpdate(ctx context.Context, core adapter.Core, updateID int64, events []*message.Event) error {
	next := []byte(strconv.FormatInt(updateID, 10))
	if len(events) == 0 {
		// 仅有位置推进而无业务事件时，单独保存游标。
		return core.SaveCursor(ctx, next)
	}
	admissions, err := core.EmitBatch(ctx, events, adapter.Cursor(next))
	if err != nil {
		return err
	}
	for i, admitted := range admissions {
		if !admitted {
			// 该项未入队，但游标已提交，不要重放整批。
			_ = i
		}
	}
	return nil
}

func resetCursor(ctx context.Context, core adapter.Core, events []*message.Event) error {
	// 省略 Cursor 选项保留原值；显式传 adapter.Cursor(nil) 清空游标。
	_, err := core.EmitBatch(ctx, events, adapter.Cursor(nil))
	return err
}
```

Core 先验证整批事件，再在同一事务提交会话状态和游标。`admissions` 按输入顺序返回入队结果，某项为 `false` 时不要重放整批。独立 Bot 则在所有回调成功后才持久化游标。

## 启动时检查账号

在 `Start` 中使用传入的 `ctx` 验证凭据（例如请求平台的身份接口），失败即返回错误，便于管理者在 WebUI 或 CLI 中立即看到原因。连不上平台时返回 `errcode.Unavailable`：账号会显示「重连中」，Core 反复调用 `Start`，直到平台恢复。其他错误使账号变为「失败」，不再重试。

运行期间遇到不可恢复的故障（如 token 被吊销）时，调用 `core.ReportFailure` 关闭上报并通知 Core：

```go
package component

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

type accountConfig struct {
	APIBase string `json:"api_base"`
	Token   string `json:"token"`
}

func verifyCredentials(ctx *adapter.Context, cfg accountConfig) (adapter.Account, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, cfg.APIBase+"/me", nil)
	if err != nil {
		return adapter.Account{}, err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.Token)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return adapter.Account{}, errcode.Unavailable.New("platform is unreachable")
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized {
		return adapter.Account{}, errcode.Unauthenticated.New("platform rejected account token")
	}
	if resp.StatusCode != http.StatusOK {
		return adapter.Account{}, errcode.Unavailable.New("platform /me returned " + resp.Status)
	}

	var me struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&me); err != nil {
		return adapter.Account{}, err
	}
	return adapter.Account{ID: me.ID, DisplayName: me.Name}, nil
}

func handleTokenRevoked(ctx context.Context, core adapter.Core) error {
	// ReportFailure 会先关闭本实例的事件与游标写入，再上报致命错误。
	return core.ReportFailure(ctx, errcode.Unauthenticated.New("platform token was revoked"))
}
```

## 上报断线与重连

平台暂时连不上、适配器正在重连时，调用 `core.ReportConnection` 传入原因，恢复后传入 `nil`。账号会显示「重连中」和这条原因，仍可停用或发送消息：

```go
package component

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func reportReceive(ctx context.Context, core adapter.Core, receiveErr error) error {
	if receiveErr != nil {
		// 管理者会看到这条说明，不要写入凭据。
		return core.ReportConnection(ctx, errcode.Unavailable.New("platform connection lost"))
	}
	return core.ReportConnection(ctx, nil)
}
```

- 每次重连失败都可以上报，以便更新原因。连接正常时重复传入 `nil` 不会发出请求。
- 在 `Start` 返回前上报的原因随账号一起生效，适合需要等待平台主动连入的适配器。
- 不调用此方法的适配器始终显示在线。放弃重连时改用 `core.ReportFailure`。

## 下一步

| 文档 | 内容 |
| --- | --- |
| [消息发送、格式声明与命令菜单](./adapter-messaging.md) | `ChainSender`、`SendPlanner`、媒体读取、格式策略、预检、历史补拉与命令菜单 |
| [平台权限、事件、片段与动作](./adapter-extensions.md) | 平台权限、扩展事件、自定义消息片段编解码、动作声明与发现 |
| [回调、账号页面、测试与发布](./adapter-http.md) | Webhook 路由、WebUI 账号配置页、单元测试、`sdk/debug` 联调与发布 |
| [插件规范](./rules.md) | 内存、日志、命名与发布前检查要求 |
