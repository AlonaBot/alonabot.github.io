---
title: 生命周期与 Hook
description: 在插件启动和停止时做事，在消息处理前后插入逻辑。
---

## 生命周期回调

通过生命周期回调管理连接与后台任务：

```go
func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	var client *http.Client

	p.OnStart(func(ctx context.Context) error {
		client = &http.Client{Timeout: 10 * time.Second}
		return nil
	})

	p.OnStop(func(ctx context.Context) error {
		client.CloseIdleConnections()
		return nil
	})

	p.Command("fetch").Handle(func(c *sdk.CommandContext) error {
		// 这里可以使用 client
		return c.Reply("ok")
	})

	return p
}
```

| 回调 | 什么时候执行 | 用来做什么 |
| --- | --- | --- |
| `OnStart` | 配置和数据库准备好之后，开始接收消息之前 | 建立连接、加载数据、检查配置 |
| `OnReady` | 即将开始接收消息时 | 检查就绪条件，错误使激活失败 |
| `OnActivated` | 已开始接收业务调用 | 调用 Core、发送通知、运行后台工作 |
| `OnSleep` | 空闲休眠时，先于 `OnStop` | 保存休眠前状态 |
| `OnStop` | 停止之前 | 关闭连接、结束后台协程 |

- `OnStart` 返回错误时插件启动失败，错误会显示在日志和管理界面里。配置不对时在这里报错，比运行到一半才出错好。
- 每种回调只能注册一次。
- `OnStart` 和 `OnReady` 用于初始化和检查就绪条件。发送消息及其他需要激活的调用放在 `OnActivated`。
- 数据库由框架打开和关闭，不用在这里处理。

### 后台协程

按小时向 `session` 指定的会话发送状态。Core 激活后启动回调，停止时取消 `ctx` 并等待回调退出，再执行 `OnSleep`（空闲停止时）和 `OnStop`。

```go
p.OnActivated(func(ctx context.Context) {
    ticker := time.NewTicker(time.Hour)
    defer ticker.Stop()

    for {
        select {
        case <-ctx.Done():
            return
        case <-ticker.C:
            if err := send.SendText(ctx, session, "Still running."); err != nil {
                slog.Warn("send status", "error", err)
            }
        }
    }
})
```

## 消息 Hook

Hook 在消息处理和发送前后执行，用于过滤、统计与改写。

### 处理之前：PreEvent

在任何 Handler 之前执行，可以修改消息内容，或者拦下来不让处理：

```go
	p.PreEvent(event.MessageCreated).
		Handle(func(c *sdk.PreEventContext, e *message.CreatedPayload) (*message.CreatedPayload, error) {
			if strings.Contains(e.Chain.Text(), "spam") {
				c.StopPropagation()
			}
			return nil, nil
		})
```

返回 `nil` 表示不修改。调用 `c.StopPropagation()` 后，这条消息不再交给任何 Handler。

### 发送之前：BeforeSend

Core 在发送或编辑消息前执行已激活插件的 `BeforeSend`，这些 Hook 可以改写其他插件的消息。下面只记录片段数，返回 `nil, nil` 以保留消息链：

```go
	p.BeforeSend().
		Handle(func(c *sdk.BeforeSendContext, to string, chain message.Chain) (message.Chain, error) {
			c.Logger().Debug("outgoing message", "session", to, "segments", len(chain))
			return nil, nil
		})
```

只给本插件的回复加签名时，在回复 Handler 里写 `c.Reply("Done.\n— sent by todo bot")`。

### 发送之后：AfterSend

```go
	p.AfterSend().
		Handle(func(c *sdk.AfterSendContext, to string, _ *message.SendResult, sendErr error) error {
			if sendErr != nil {
				c.Logger().Warn("send failed", "to", to, "error", sendErr)
			}
			return nil
		})
```

### 顺序

多个 Hook 按 `Priority` 从小到大执行，缺省是 0：

```go
p.PreEvent(event.MessageCreated).Priority(-100).Handle(filter)
```

Hook 会拖慢每一条消息的处理，里面不要做耗时的事。

## AI Hook

`sdk/agent/hook` 提供模型与工具执行阶段的 Hook：

| 阶段 | 用途 |
| --- | --- |
| `BeforeRun`、`BeforeRequest` | 调整运行与模型输入 |
| `RewriteResponse`、`RewriteStream` | 改写完整响应或流式增量 |
| `BeforeToolCall`、`AfterToolCall` | 调整工具参数与结果 |

通过插件对象与稳定 ID 注册，用 `Priority` 设置阶段内顺序。回调接收 `*sdk.AgentHookContext`，可读取调用方、用户与会话身份。生成入口见[调用大模型](llm.md)。

请求视图中的 `Persona` 是当前人格提示，`Injections` 按模型接收顺序排列。`Injection(pluginID, key)` 读取指定段，`SystemText()` 返回拼接后的系统提示。请求 Hook 可替换本次请求的人格。
