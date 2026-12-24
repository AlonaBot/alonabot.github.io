---
title: Agent SDK
description: 调用 Agent 工具循环、主动对话轮次与只读会话上下文。
---

当单次生成（[`sdk/ai/llm`](llm.md)）不足以满足需求时，`sdk/agent` 及其子包 `turn` 提供三类高阶接口；执行阶段拦截见 [AI Hook](agent-hooks.md)。

| 入口 | 用途 |
| --- | --- |
| `agent.Run` / `agent.RunStream` | 运行模型与工具循环，将结果返回给插件自行处理（不自动发往聊天） |
| `turn.Run` / `turn.Get` | 在目标会话 SID 排队执行一轮 **Turn**，由 Agent 自动投递回复，支持实时事件、查询状态、取消、追问与引导 |
| `agent.GetContext` | 只读读取会话的人格、Agent 对话历史、摘要、归档消息与模型信息 |

## 工具循环

`agent.Run` 执行多步模型与工具调用并返回 `agent.RunResult`（`RunID`、`Text`、`Steps` 及各请求上报的 Token 合计）。`RunRequest.Tools` 为 `nil` 时使用开放给 Agent 的工具，指定 `Names` 限定为完整工具名列表，空切片 `&agent.ToolSelection{}` 禁用工具。

需要实时接收输出与工具进度时使用 `agent.RunStream(ctx, req, onEvent)`，事件按 `Kind` 分为 `agent.TextDelta`（`Text`）、`agent.ToolStarted`（`Call`）与 `agent.ToolFinished`（`Result`）；回调返回错误会取消调用，传入 `nil` 返回 `errcode.InvalidArgument`：

```go title="run.go"
package plugin

import (
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
)

func lookupWeather(c *sdk.CommandContext, city string) error {
	result, err := agent.Run(c, agent.RunRequest{
		Input: llm.Request{
			Messages: []llm.Message{{
				Role: llm.RoleUser,
				Text: "Check the weather in " + city + " and summarize it in one sentence.",
			}},
		},
		Tools: &agent.ToolSelection{Names: []string{"weather/lookup"}},
	})
	if err != nil {
		return err
	}
	for _, step := range result.Steps {
		if step.Kind == agent.ToolStep && step.Tool != nil && step.Tool.Failure != nil {
			slog.Warn("tool step failed", "tool", step.Tool.Call.Name, "code", step.Tool.Failure.Code)
		}
	}
	return c.Reply(result.Text)
}

func streamAnalysis(c *sdk.CommandContext, prompt string) error {
	var out strings.Builder
	req := agent.RunRequest{
		Input: llm.Request{Messages: []llm.Message{{Role: llm.RoleUser, Text: prompt}}},
	}
	result, err := agent.RunStream(c, req, func(event agent.RunEvent) error {
		switch event.Kind {
		case agent.TextDelta:
			out.WriteString(event.Text)
		case agent.ToolStarted:
			slog.Info("tool started", "tool", event.Call.Name, "call_id", event.Call.CallID)
		case agent.ToolFinished:
			slog.Info("tool finished", "tool", event.Result.Call.Name, "failed", event.Result.Failure != nil)
		}
		return nil
	})
	if err != nil {
		if out.Len() > 0 {
			_ = c.Reply(out.String())
		}
		return err
	}
	return c.Reply(result.Text)
}
```

## 主动对话轮次：turn.Run 与句柄

`turn.Run` 在指定会话 SID 中排队执行一轮对话并自动向平台发送回复，返回仅保存 `run_id` 的 **Turn 句柄**（`turn.Handle`）。重载后可用保存的 `handle.ID()` 通过 `turn.Get(ctx, id)` 重新连接（仅限原创建插件）。

`turn.Request` 包含 `Session`（聊天 Handler 中可留空，后台任务必填）、`Input`（`message.Chain`，自动授予媒体权限）、`Instruction`（单轮指令）与 `Metadata`（传给 `BeforeRun` Hook 的注解）。

| 方法 | 说明 |
| --- | --- |
| `handle.ID()` | 本地返回 `run_id`（不发 RPC） |
| `handle.Status(ctx)` | 查询阶段：`turn.Queued`、`turn.Running`、`turn.Completed`、`turn.Silent`、`turn.Failed`、`turn.Cancelled`、`turn.Interrupted` |
| `handle.Events(ctx, fn)` | 订阅实时 `turn.Event`（含 `RunEvent` 及 `turn.OutputReady`、`turn.Sent`、`turn.Ended`），返回终态 `turn.Status`，无历史回放 |
| `handle.Result(ctx)` | 等待并返回 `turn.Result`（将候选输出 `Run`/`Model` 与平台投递回执 `Deliveries` 分开记录）；从轮次结束起计保留期，期内可重复读取 |
| `handle.Cancel(ctx)` | 请求停止后续工作，保留已产生效果，返回当前 `turn.Status` |
| `handle.Steer(ctx, chain)` | 向运行中的 Turn 注入补充输入，返回 `turn.SteerAccepted` 或 `turn.SteerRejected` |
| `handle.FollowUp(ctx, chain)` | 在原会话中排队追加新一轮 Turn（工具回调内对同会话调用时，须先返回工具再等待新 Turn） |

```go title="turn.go"
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/turn"
	"github.com/AlonaBot/AlonaBot/sdk/kv"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func runDailySummary(c *sdk.TaskContext, sessionSID string) error {
	handle, err := turn.Run(c, turn.Request{
		Session:     sessionSID,
		Input:       message.Chain{message.Text("Daily standup notes are ready.")},
		Instruction: "Summarize today's highlights in three bullet points.",
		Metadata:    map[string]string{"source": "daily-summary"},
	})
	if err != nil {
		return err
	}
	if err := kv.Set(c, "turn/"+sessionSID, []byte(handle.ID())); err != nil {
		return err
	}

	status, err := handle.Events(c, func(e turn.Event) error {
		switch e.Kind {
		case turn.OutputReady:
			slog.Info("turn output ready", "run_id", e.RunID, "len", len(e.Text))
		case turn.Sent:
			if e.Delivery != nil {
				slog.Info("turn delivery", "accepted_len", len(e.Delivery.Accepted), "unknown", e.Delivery.Unknown)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	slog.Info("turn ended", "run_id", handle.ID(), "status", status)

	res, err := handle.Result(c)
	for _, d := range res.Deliveries {
		if d.Unknown || d.Accepted != d.Text {
			slog.Warn("partial or uncertain delivery", "run_id", handle.ID(), "unknown", d.Unknown)
		}
	}
	return err
}

func steerOrFollowUp(c *sdk.CommandContext, note string) error {
	rawID, ok, err := kv.Get(c, "turn/"+c.Session())
	if err != nil || !ok {
		return c.Reply("No active turn found for this chat.")
	}
	handle, err := turn.Get(c, string(rawID))
	if err != nil {
		return err
	}
	status, err := handle.Status(c)
	if err != nil {
		return err
	}
	slog.Debug("active turn status", "run_id", handle.ID(), "status", status)

	input := message.Chain{message.Text(note)}
	receipt, err := handle.Steer(c, input)
	if err != nil {
		return err
	}
	if receipt == turn.SteerRejected {
		next, err := handle.FollowUp(c, input)
		if err != nil {
			return err
		}
		if err := kv.Set(c, "turn/"+c.Session(), []byte(next.ID())); err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Queued follow-up turn %s.", next.ID()))
	}
	return c.Reply(fmt.Sprintf("Steered turn %s (%s).", handle.ID(), receipt))
}

func cancelActiveTurn(c *sdk.CommandContext) error {
	rawID, ok, err := kv.Get(c, "turn/"+c.Session())
	if err != nil || !ok {
		return err
	}
	handle, err := turn.Get(c, string(rawID))
	if err != nil {
		return err
	}
	status, err := handle.Cancel(c)
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("Turn %s is now %s.", handle.ID(), status))
}
```

## 读取会话上下文：GetContext

`agent.GetContext(ctx, agent.ContextRequest{Session: ...})` 只读返回会话状态，不触发运行或写入历史（聊天 Handler 中省略 `Session` 继承当前会话，后台任务必填；受 `hook_allowed_plugins` 控制）。

| 字段 | 说明 |
| --- | --- |
| `PersonaName`、`PersonaPrompt` | 当前人格标识与系统提示 |
| `Summary`、`RecentMessages` | 压缩摘要与近期 `[]llm.Message`（启用 `member_sessions` 时，仅传入群聊 SID 的后台任务无法获取成员专属历史，二者为空） |
| `ArchiveAvailable`、`ArchivedMessages` | 归档开关及按时间升序排列的 `[]agent.HistoryMessage`（读取前须先检查 `ArchiveAvailable`，`Chain` 需自行解码） |
| `ConfiguredModel`、`LastUsedModel`、`ReasoningEffort` | 配置模型、最近实际使用模型与当前推理强度 |

```go title="context.go"
package plugin

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func inspectSession(c *sdk.CommandContext) error {
	ctxData, err := agent.GetContext(c, agent.ContextRequest{})
	if err != nil {
		return err
	}

	var b strings.Builder
	fmt.Fprintf(&b, "Persona: %s | Model: %s\n", ctxData.PersonaName, ctxData.ConfiguredModel)
	fmt.Fprintf(&b, "Recent Agent messages: %d\n", len(ctxData.RecentMessages))
	if ctxData.ArchiveAvailable {
		fmt.Fprintf(&b, "Archived messages: %d\n", len(ctxData.ArchivedMessages))
		for _, item := range ctxData.ArchivedMessages {
			var chain message.Chain
			if err := json.Unmarshal(item.Chain, &chain); err != nil {
				return err
			}
			fmt.Fprintf(&b, "- %s: %s\n", item.DisplayName, chain.Text())
		}
	}
	return c.Reply(b.String())
}
```
