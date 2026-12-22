---
title: AI Hook
description: 使用 sdk/agent/hook 在 Agent 运行、模型请求、流式输出、工具调用和上下文压缩的 10 个阶段拦截或观察。
---

`sdk/agent/hook` 定义了 10 个 Agent 执行阶段：修改型 Hook 用 `p.AgentHook(phase, id)` 注册，只读观察者用 `p.AgentObserver(phase, id)` 注册。`id` 须为稳定的非空标识（小写字母、数字、下划线或点号），支持 `.Priority(n)`（越小越先执行）与 `.Optional()`（调用出错时允许跳过）。回调接收 `*sdk.AgentHookContext`，可读取调用方、用户和会话信息。

| 阶段 | 注册入口 | 输入 / 返回 | 用途 |
| --- | --- | --- | --- |
| `BeforeRun` | `p.AgentHook` | `RunInput` → `RunPatch` | 修改运行请求、写入 Run 级提示注入或静默跳过本轮对话（`Skip: true`） |
| `BeforeRequest` | `p.AgentHook` | `RequestInput` → `RequestPatch` | 读取人格与注入、替换单次请求的人格/模型/工具/消息、增删提示注入 |
| `RewriteResponse` | `p.AgentHook` | `ResponseInput` → `ResponsePatch` | 改写非流式完整模型响应文本 |
| `RewriteStream` | `p.AgentHook` | `StreamInput` → `StreamPatch` | 跨 `Start`/`Delta`/`End`/`Abort` 有状态改写流式输出增量 |
| `BeforeToolCall` | `p.AgentHook` | `ToolCallInput` → `ToolCallPatch` | 在 Schema 与策略校验前修改工具 JSON 参数 |
| `AfterToolCall` | `p.AgentHook` | `ToolResultInput` → `ToolResultPatch` | 改写返回给模型的工具结果文本 |
| `OnResponse` | `p.AgentObserver` | `ResponseOutcome` | 观察改写后的模型响应（含部分输出与失败） |
| `AfterRun` | `p.AgentObserver` | `RunOutcome` | 观察完整运行步骤、投递结果、跳过状态与历史写入状态 |
| `BeforeCompact` | `p.AgentHook` | `CompactInput` → `CompactPatch` | 在上下文摘要压缩前追加重点段落 |
| `AfterCompact` | `p.AgentObserver` | `CompactOutcome` | 观察已发布压缩检查点移出的记录与摘要 |

## 运行与请求阶段：`BeforeRun` 与 `BeforeRequest`

`BeforeRun` 可读取来自 `agent.RunTurn` 的 `in.Metadata`，返回 `Skip: true` 可在调用模型前静默结束本轮对话。`BeforeRequest` 的 `in.Request.Persona` 是当前人格，`in.Injection(pluginID, key)` 读取指定插件的注入段，`in.SystemText()` 返回拼接后的完整系统提示；`RequestPatch.Persona` 仅替换本次请求的人格，`Injections` 支持 `hook.Upsert`/`hook.Delete` 及 `hook.Request`（单次请求）或 `hook.Run`（整次运行）作用域：

```go title="run_and_request.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerRunAndRequestHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeRun, "guard").Priority(-10).Handle(
		func(c *sdk.AgentHookContext, in hook.RunInput) (hook.RunPatch, error) {
			if in.Metadata["silent_check"] == "true" && len(in.Inputs) == 0 {
				return hook.RunPatch{Skip: true}, nil
			}
			return hook.RunPatch{
				Injections: []hook.InjectionChange{{
					Op:    hook.Upsert,
					Key:   "run_rules",
					Scope: hook.Run,
					Text:  "Cite ticket IDs when referencing support cases.",
				}},
			}, nil
		},
	)

	p.AgentHook(hook.BeforeRequest, "persona_and_style").Handle(
		func(c *sdk.AgentHookContext, in hook.RequestInput) (hook.RequestPatch, error) {
			if prev, ok := in.Injection("alonabot-plugin-memory", "profile"); ok {
				slog.Debug("found memory injection", "len", len(prev.Text))
			}
			slog.Debug("effective system prompt", "bytes", len(in.SystemText()))

			patch := hook.RequestPatch{}
			if c.IsGroup() {
				briefPersona := "You are a concise group assistant."
				patch.Persona = &briefPersona
				patch.Injections = []hook.InjectionChange{{
					Op:    hook.Upsert,
					Key:   "group_style",
					Scope: hook.Request,
					Text:  "Keep replies under three sentences.",
				}}
			}
			return patch, nil
		},
	)
}
```

## 响应改写阶段：`RewriteResponse` 与 `RewriteStream`

非流式响应通过 `RewriteResponse` 一次性改写文本；流式响应通过 `RewriteStream` 按 `hook.Start`、`hook.Delta`、`hook.End`、`hook.Abort` 四个阶段处理，并用 `State`（`json.RawMessage`，传 `nil` 清除）在同一次 `RequestID` 的分片之间传递状态：

```go title="rewrite.go"
package plugin

import (
	"encoding/json"
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

type streamBuffer struct {
	Pending string `json:"pending"`
}

func registerRewriteHooks(p *sdk.Plugin) {
	p.AgentHook(hook.RewriteResponse, "trim").Handle(
		func(c *sdk.AgentHookContext, in hook.ResponseInput) (hook.ResponsePatch, error) {
			trimmed := strings.TrimSpace(in.Response.Text)
			return hook.ResponsePatch{Text: &trimmed}, nil
		},
	)

	p.AgentHook(hook.RewriteStream, "redact_secret").Handle(
		func(c *sdk.AgentHookContext, in hook.StreamInput) (hook.StreamPatch, error) {
			switch in.Phase {
			case hook.Start:
				raw, _ := json.Marshal(streamBuffer{})
				return hook.StreamPatch{State: raw}, nil
			case hook.Delta:
				var buf streamBuffer
				_ = json.Unmarshal(in.State, &buf)
				combined := strings.ReplaceAll(buf.Pending+in.Text, "SECRET", "[redacted]")
				raw, _ := json.Marshal(streamBuffer{})
				return hook.StreamPatch{Texts: []string{combined}, State: raw}, nil
			case hook.End:
				var buf streamBuffer
				_ = json.Unmarshal(in.State, &buf)
				if buf.Pending != "" {
					return hook.StreamPatch{Texts: []string{buf.Pending}}, nil
				}
				return hook.StreamPatch{}, nil
			case hook.Abort:
				if in.Failure != nil {
					slog.Warn("stream aborted", "request_id", in.Meta.RequestID, "code", in.Failure.Code)
				}
				return hook.StreamPatch{}, nil
			default:
				return hook.StreamPatch{}, nil
			}
		},
	)
}
```

## 工具调用阶段：`BeforeToolCall` 与 `AfterToolCall`

`BeforeToolCall` 仅可修改工具参数，Agent 随后仍按 JSON Schema 与工具策略校验；`AfterToolCall` 仅替换展示给模型的文本，保留原始执行输出 `in.Result.Raw`：

```go title="tool_hooks.go"
package plugin

import (
	"encoding/json"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerToolHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeToolCall, "default_limit").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolCallInput) (hook.ToolCallPatch, error) {
			if in.Call.Name != "alonabot-plugin-search/query" {
				return hook.ToolCallPatch{}, nil
			}
			var args map[string]any
			if err := json.Unmarshal(in.Call.Arguments, &args); err != nil {
				return hook.ToolCallPatch{}, nil
			}
			if _, ok := args["limit"]; !ok {
				args["limit"] = 5
				raw, err := json.Marshal(args)
				if err != nil {
					return hook.ToolCallPatch{}, err
				}
				patched := json.RawMessage(raw)
				return hook.ToolCallPatch{Arguments: &patched}, nil
			}
			return hook.ToolCallPatch{}, nil
		},
	)

	p.AgentHook(hook.AfterToolCall, "truncate").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolResultInput) (hook.ToolResultPatch, error) {
			if len(in.Result.Text) <= 2000 {
				return hook.ToolResultPatch{}, nil
			}
			short := strings.TrimSpace(in.Result.Text[:2000]) + "\n...[truncated]"
			return hook.ToolResultPatch{Text: &short}, nil
		},
	)
}
```

## 运行观察阶段：`OnResponse` 与 `AfterRun`

观察者不修改任何内容；某个观察者报错时 Agent 记录日志并继续通知后续观察者：

```go title="observers.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerObservers(p *sdk.Plugin) {
	p.AgentObserver(hook.OnResponse, "metrics").Handle(
		func(c *sdk.AgentHookContext, out hook.ResponseOutcome) error {
			slog.Info("model response observed",
				"request_id", out.Meta.RequestID,
				"model", out.Response.Model,
				"stop_reason", out.Response.StopReason,
				"failed", out.Failure != nil,
			)
			return nil
		},
	)

	p.AgentObserver(hook.AfterRun, "audit").Handle(
		func(c *sdk.AgentHookContext, out hook.RunOutcome) error {
			slog.Info("agent run finished",
				"run_id", out.Meta.RunID,
				"steps", len(out.Result.Steps),
				"deliveries", len(out.Deliveries),
				"skipped", out.Skipped,
				"history_written", out.HistoryWritten,
			)
			return nil
		},
	)
}
```

## 上下文压缩阶段：`BeforeCompact` 与 `AfterCompact`

自动压缩（`hook.CompactAuto`）与手动 `/compact`（`hook.CompactManual`，此时 `Meta.RunID` 为空）共用以下两个阶段：

- `BeforeCompact` 在选定待压缩记录后执行（切换备用模型时可能再次调用）。`hook.CompactSummary` 模式下，非空 `AppendFocus` 会按插件 ID 标注追加在用户重点之后；`hook.CompactTrim` 模式直接裁剪并忽略 `AppendFocus`。必需钩子出错会中止压缩，`.Optional()` 允许跳过。内部摘要请求不触发 `BeforeRequest` 和 `OnResponse`。
- `AfterCompact` 在检查点发布后同步执行，`out.Records` 仅包含实际移出工作上下文的记录（裁剪模式 `out.Summary` 为空）；观察者出错不影响已发布的检查点。

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeCompact, "memory").Optional().Handle(
		func(c *sdk.AgentHookContext, in hook.CompactInput) (hook.CompactPatch, error) {
			if in.Mode != hook.CompactSummary {
				return hook.CompactPatch{}, nil
			}
			return hook.CompactPatch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AgentObserver(hook.AfterCompact, "memory").Handle(
		func(c *sdk.AgentHookContext, out hook.CompactOutcome) error {
			slog.Info("checkpoint published",
				"session", out.Meta.Session,
				"trigger", out.Trigger,
				"mode", out.Mode,
				"removed_records", len(out.Records),
			)
			return nil
		},
	)
}
```

单次文本生成见[调用大模型](llm.md)，主动对话轮次与工具循环见 [Agent SDK](agent-sdk.md)。
