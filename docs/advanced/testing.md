---
title: 测试进阶
description: 模拟平台返回、检查 Adapter 调用、裁剪能力、多账号并行、后台发送、可控时钟与连接运行中的 Core。
---

基础测试用法见[插件测试](../tutorial/testing.md)。本页介绍 `plugintest` 中精确控制平台能力、调用记录、时钟与真机 Core 的方法。

## 模拟平台返回与裁剪能力

`Operations` 定制测试 Adapter 对发送、编辑、撤回、平台动作、转发读取与命令菜单的响应；`Capabilities` 替换测试账号默认启用的能力集合，用于测试平台不支持某功能时的降级分支：

```go
package plugin

import (
	"context"
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func TestSimulatedBehaviorAndCapabilities(t *testing.T) {
	p := sdk.NewPlugin()
	p.Command("md").Handle(func(c *sdk.CommandContext) error {
		md := message.Markdown("**Hello**")
		_, err := c.Send(md)
		if errcode.Of(err) == errcode.Unsupported {
			return c.Reply(md.PlainText().Text)
		}
		return err
	})

	// 只保留 message.send，不声明 message.markdown，验证自动降级为纯文本。
	h := plugintest.New(t).Plugin(p).
		Capabilities("message.send").
		Operations(plugintest.Behavior{
			Send: func(ctx context.Context, call plugintest.Call) (*message.SendResult, *errcode.Error) {
				return call.SendResult, nil
			},
		}).Start()

	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/md").RequireReply(t, "Hello")
}
```

`call.SendResult` 为默认成功回执，可修改为部分成功、拒绝或状态未知后返回。多账号测试时在各自的 `InstanceConfig.Behavior` 中配置。已声明但未提供回调的平台动作返回 `errcode.Unsupported`。

## 检查 Adapter 收到的调用

单次注入产生的调用记录在 `result.Calls` 中；全套测试已完成的操作可通过 `h.Calls()` 获取快照，或用 `h.WaitCalls(ctx, n)` 等待异步操作达到 `n` 条：

```go
package plugin

import (
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
)

func TestInspectCalls(t *testing.T) {
	h := plugintest.New(t).Plugin(New()).Start()
	alice := plugintest.User{ID: "alice"}
	chat := plugintest.Private(alice.ID)

	result := h.Text(chat, alice, "/todo add buy milk")
	if len(result.Calls) == 0 {
		t.Fatal("expected at least one adapter call")
	}
	if got := result.Calls[0].Operation; got == "" {
		t.Fatalf("empty operation in call: %+v", result.Calls[0])
	}

	calls, err := h.WaitCalls(t.Context(), len(result.Calls))
	if err != nil {
		t.Fatal(err)
	}
	if len(h.Calls()) < len(calls) {
		t.Fatalf("unexpected call count: %d", len(h.Calls()))
	}
}
```

每条 `plugintest.Call` 包含 `Operation`、`AdapterID`、`InstanceID`、`To`、`Chain`、`Params`、`SendResult` 与 `Err`。

## 调用 Handler 之前就失败的情况

参数解析失败、权限不足发生在 Handler 调用之前，记录在 `result.Diagnostics` 而非 `result.Outcomes`：

```go
result := h.Text(chat, alice, "/echo")
result.RequireReply(t, "Usage: /echo <text>")
d := result.Diagnostics[0]
if d.Phase != plugintest.PhaseArguments || errcode.Of(d.Err) != errcode.InvalidArgument {
	t.Fatalf("diagnostic = %+v", d)
}
```

`Phase` 取值 `plugintest.PhaseArguments`（参数解析）或 `plugintest.PhaseAdmission`（权限、生命周期等准入）。

## 图片和文件

用 `h.Fixture` 准备平台文件并注入含附件的消息，`result.Sends[i].Media` 保存 Adapter 实际拉取到的出站字节（含 `Data`、`MIME`、`Filename`）：

```go
source := h.Fixture(plugintest.InstanceID, "pixel", plugintest.Media{Data: pngBytes, MIME: "image/png"})
result := h.Message(plugintest.Private(alice.ID), alice,
	message.Chain{message.Text("/copy"), message.File(source, "input.png")})
if len(result.Sends) != 1 || len(result.Sends[0].Media) != 1 {
	t.Fatalf("expected one media reply: %+v", result)
}
```

## 多个账号、平台管理员与并行注入

`Instance` 替换默认账号，`AllowedInstances` 收紧主动发送权限，`AdminOn(平台, 用户)` 为指定平台设置管理员，`h.Submit` 并行提交消息：

```go
package plugin

import (
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func TestMultiInstanceAndAdminOn(t *testing.T) {
	p := sdk.NewPlugin()
	p.Command("ping").Handle(func(c *sdk.CommandContext) error { return c.Reply("pong") })
	p.Command("reload").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
		return c.Reply("reloaded")
	})

	h := plugintest.New(t).Plugin(p).
		Instance(plugintest.InstanceConfig{AdapterID: "first", InstanceID: "one", AccountID: "bot1"}).
		Instance(plugintest.InstanceConfig{AdapterID: "first", InstanceID: "two", AccountID: "bot2"}).
		DefaultInstance("first", "one").
		AllowedInstances(p, "one").
		AdminOn("first", "alice").Start()

	alice := plugintest.User{ID: "alice"}
	bob := plugintest.User{ID: "bob"}

	first := h.Submit(plugintest.Private("alice").OnInstance("one"), alice, message.Text("/reload"))
	second := h.Submit(plugintest.Private("bob").OnInstance("two"), bob, message.Text("/ping"))

	r1, err := first.Wait(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	r1.RequireReply(t, "reloaded")

	r2, err := second.Wait(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	r2.RequireReply(t, "pong")
}
```

## 后台发送与可控时钟

不属于某次注入的发送（后台协程、定时任务）使用 `h.WaitBackgroundSends(ctx, n)` 等待并消费，或用 `h.TakeBackgroundSends()` 立即取出（每条只消费一次）；需要控制时间推进时使用 `plugintest.NewClock`：

```go
package plugin

import (
	"testing"
	"time"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func TestClockAndBackgroundSends(t *testing.T) {
	p := sdk.NewPlugin()
	sid := message.SID(plugintest.InstanceID, message.ChatPrivate, "alice", "")
	p.Every("heartbeat", time.Minute).Handle(func(c *sdk.TaskContext) error {
		_, err := c.SendTo(sid, message.Text("tick"))
		return err
	})

	clock := plugintest.NewClock(time.Date(2040, 1, 1, 0, 0, 0, 0, time.UTC))
	t.Cleanup(clock.Close)
	h := plugintest.New(t).Plugin(p).WithClock(clock).Start()

	clock.Advance(time.Minute)
	records, err := h.WaitBackgroundSends(t.Context(), 1)
	if err != nil {
		t.Fatal(err)
	}
	if records[0].Text() != "tick" {
		t.Fatalf("got %q, want tick", records[0].Text())
	}
	if extra := h.TakeBackgroundSends(); len(extra) != 0 {
		t.Fatalf("unexpected extra sends: %d", len(extra))
	}
}
```

定时任务、动态任务、延续期限和 `c.Wait` 均使用该时钟；创建绝对时间任务时基于 `clock.Now()`。

## 测试运行中的 Core {#测试运行中的-core}

`plugintest.Connect` 连接运行中的 Core 并向真实 Adapter 账号注入消息，结果结构与本地测试一致：

```go
token, err := os.ReadFile("../data/admin_token")
if err != nil {
	t.Fatal(err)
}
client := &debug.Client{URL: "http://127.0.0.1:7650", Token: strings.TrimSpace(string(token))}
conn, err := plugintest.Connect(context.Background(), client,
	plugintest.InstanceConfig{AdapterID: "telegram", InstanceID: "main", AccountID: "123456"})
if err != nil {
	t.Fatal(err)
}
defer conn.Close()
result, err := conn.Text(t.Context(), plugintest.Private("987654"), plugintest.User{ID: "987654"}, "/ping")
if err != nil {
	t.Fatal(err)
}
result.RequireReply(t, "pong")
```

注入消息照常经过路由与权限检查，回复会发往真实平台。`conn.Client` 也可列出与调用平台动作。

### 直接使用 `sdk/debug` 客户端

不需要 `plugintest` 包装时，可直接通过 `sdk/debug.Client` 查询实例与操作 Schema、调用平台动作或注入标准事件：

```go
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/debug"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func main() {
	rawToken, err := os.ReadFile("./data/admin_token")
	if err != nil {
		log.Fatal(err)
	}
	client := &debug.Client{
		URL:   "http://127.0.0.1:7650",
		Token: strings.TrimSpace(string(rawToken)),
	}
	ctx := context.Background()

	// 1. 列出所有 Adapter 实例（含已停止与失败实例）。
	instances, err := client.Instances(ctx)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("instances: %s\n", instances)

	// 2. 查看指定运行中实例的操作名称、版本与 Schema（空名称返回全部）。
	ops, err := client.Operations(ctx, "main", "sdk/message.send")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("matching operations: %d\n", len(ops))

	// 3. 调用操作：会话操作填 To（聊天 SID），账号操作填 Instance。
	callResult, err := client.Invoke(ctx, debug.Call{
		Name:    "sdk/message.send",
		Version: 1,
		To:      "main:private:987654",
		Params:  json.RawMessage(`{"chain":{"segments":[{"text":{"text":"hello from debug"}}]}}`),
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("invoke trace: %s\n", callResult.TraceID)

	// 4. 注入一条标准事件，观察路由、权限检查、诊断与真实回复。
	eventResult, err := client.Inject(ctx, &message.Event{
		Type:              "message.created",
		Source:            message.SourceAdapter,
		OccurredAt:        time.Now(),
		AdapterID:         "telegram",
		AdapterInstanceID: "main",
		AccountID:         "123456",
		Session:           message.SID("main", message.ChatPrivate, "987654", ""),
		ChatType:          message.ChatPrivate,
		Actor:             &message.Actor{ExternalUserID: "987654", AdapterInstanceID: "main"},
		Payload: &message.CreatedPayload{
			PlatformMessageID: "debug-1",
			Chain:             message.Chain{message.Text("/ping")},
			ToMe:              true,
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("traces=%v replies=%d outcomes=%d diagnostics=%d\n",
		eventResult.TraceIDs, len(eventResult.Replies), len(eventResult.Outcomes), len(eventResult.Diagnostics))
}
```
