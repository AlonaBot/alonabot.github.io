---
title: 生命周期与消息 Hook
description: 管理插件的启动、就绪、激活、休眠和停止回调，并在消息处理与发送前后插入逻辑。
---

## 生命周期回调 {#lifecycle-callbacks}

插件按 `OnStart` → `OnReady` → `OnActivated` 启动；空闲休眠时先执行 `OnSleep` 再执行 `OnStop`，其余停机直接执行 `OnStop`。每种回调最多注册一次，托管数据库由 SDK 自动开关。

| 回调 | 执行时机 | 适用场景 |
| --- | --- | --- |
| `OnStart` | 配置与数据库就绪后、开始接收消息前 | 校验配置、初始化本地客户端或缓存；返回错误使启动失败 |
| `OnReady` | 即将接收消息前 | 探测上游依赖就绪状态；返回错误使激活失败 |
| `OnActivated` | 激活后后台运行（已可调用 Core） | 发送启动通知、同步动态操作、运行后台协程 |
| `OnSleep` | 空闲休眠停止前（先于 `OnStop`） | 将内存态待处理数据落盘，便于唤醒后恢复 |
| `OnStop` | 会话停止前 | 释放连接、结束资源 |

```go title="lifecycle.go"
package plugin

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/kv"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func New(notifySession string) *sdk.Plugin {
	p := sdk.NewPlugin()

	var client *http.Client
	var endpoint string

	p.OnStart(func(ctx context.Context) error {
		endpoint = p.Config().String("endpoint")
		if endpoint == "" {
			return errors.New("endpoint is required")
		}
		client = &http.Client{Timeout: 10 * time.Second}
		return nil
	})

	p.OnReady(func(ctx context.Context) error {
		req, err := http.NewRequestWithContext(ctx, http.MethodHead, endpoint, nil)
		if err != nil {
			return err
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		return resp.Body.Close()
	})

	p.OnActivated(func(ctx context.Context) {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := send.Text(ctx, notifySession, "Still running."); err != nil {
					slog.Warn("send heartbeat failed", "error", err)
				}
			}
		}
	})

	p.OnSleep(func(ctx context.Context) error {
		return kv.Set(ctx, "last_sleep", []byte(time.Now().UTC().Format(time.RFC3339)))
	})

	p.OnStop(func(ctx context.Context) error {
		if client != nil {
			client.CloseIdleConnections()
		}
		return nil
	})

	return p
}
```

- `OnStart` 与 `OnReady` 尚不能发消息或调用需要激活的 Core 服务；此类操作应放在 `OnActivated`。
- 停机时 SDK 先取消 `OnActivated` 的 `ctx` 并等待其退出，再按需依次调用 `OnSleep`（仅空闲停机）与 `OnStop`。

## 消息 Hook

Hook 在事件路由前和消息发送前后执行，用于过滤、审计或改写。同一阶段的多个 Hook 按 `Priority` 从小到大执行（缺省为 `0`）。Hook 会作用于每条消息，请勿在其中执行耗时操作。

### 处理之前：BeforeEvent {#before-processing-beforeevent}

用 `p.BeforeEvent(...)` 拦截分发前的事件。会话事件的回调接收 `*sdk.BeforeEventContext`，账号事件（如 `event.BotOnline`）的回调接收 `*sdk.AccountBeforeEventContext`。

在所有 Handler 之前运行；返回非空副本可改写载荷，返回 `nil` 保持原样，调用 `c.StopPropagation()` 阻止后续路由：

```go title="before_event.go"
package plugin

import (
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerBeforeEvent(p *sdk.Plugin) {
	p.BeforeEvent(event.MessageCreated).Priority(-100).
		Handle(func(c *sdk.BeforeEventContext, e *message.CreatedPayload) (*message.CreatedPayload, error) {
			if strings.Contains(e.Chain.Text(), "spam") {
				c.StopPropagation()
				return nil, nil
			}
			return nil, nil
		})
}
```

### 发送前后：BeforeSend 与 AfterSend

Core 在发送或编辑消息前依次执行已激活插件的 `BeforeSend`（返回 `nil, nil` 保持原消息链不变），完成后调用 `AfterSend` 报告投递回执与错误：

```go title="send_hooks.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerSendHooks(p *sdk.Plugin) {
	p.BeforeSend().Priority(10).
		Handle(func(c *sdk.SendContext, to string, chain message.Chain) (message.Chain, error) {
			slog.Debug("outgoing message", "session", to, "segments", len(chain))
			return nil, nil
		})

	p.AfterSend().
		Handle(func(c *sdk.SendContext, to string, res *message.SendResult, sendErr error) error {
			if sendErr != nil {
				slog.Warn("send failed", "to", to, "error", sendErr)
			}
			return nil
		})
}
```

只给本插件自己的回复添加后缀时，直接在回复 Handler 中拼接内容，不要使用全局 `BeforeSend`。

AI 运行、模型请求与上下文压缩阶段的 Hook 见 [AI Hook](agent-hooks.md)。
