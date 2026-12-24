---
title: AI Hook
description: 使用 sdk/agent/hook 在 Agent 运行、模型请求、正文改写、工具调用和上下文压缩的 10 个阶段拦截或观察。
---

`sdk/agent/hook` 及其子包 `compact` 定义了 10 个 Agent 执行阶段：修改型 Hook 用 `p.AgentHook(phase, id)` 注册，只读观察者用 `p.AgentObserver(phase, id)` 注册。`id` 须为稳定的非空标识（小写字母、数字、下划线或点号），支持 `.Priority(n)`（越小越先执行）与 `.Optional()`（调用出错时允许跳过）。回调接收 `*sdk.AgentHookContext`，可读取调用方、用户和会话信息。

| 阶段 | 注册入口 | 输入 / 返回 | 用途 |
| --- | --- | --- | --- |
| `hook.BeforeRun` | `p.AgentHook` | `RunInput` → `RunPatch` | 修改运行请求、写入 Run 级提示注入或静默跳过本轮对话（`Skip: true`） |
| `hook.BeforeRequest` | `p.AgentHook` | `RequestInput` → `RequestPatch` | 读取人格与注入、替换单次请求的人格/模型/工具/消息、增删提示注入 |
| `hook.RewriteResponse` | `p.AgentHook` | `ResponseInput` → `ResponsePatch` | 改写一次性生成的正文 |
| `hook.RewriteStream` | `p.AgentHook` | `StreamInput` → `StreamPatch` | 在投递前改写流式正文 |
| `hook.BeforeToolCall` | `p.AgentHook` | `ToolCallInput` → `ToolCallPatch` | 修改工具参数，或拦截调用 |
| `hook.AfterToolCall` | `p.AgentHook` | `ToolResultInput` → `ToolResultPatch` | 改写模型看到的工具结果 |
| `hook.OnResponse` | `p.AgentObserver` | `ResponseOutcome` | 观察改写后的模型响应（含部分输出与失败） |
| `hook.AfterRun` | `p.AgentObserver` | `RunOutcome` | 观察完整运行步骤、投递结果、跳过状态与历史写入状态 |
| `compact.Before` | `p.AgentHook` | `compact.Input` → `compact.Patch` | 在上下文摘要压缩前追加重点段落 |
| `compact.After` | `p.AgentObserver` | `compact.Outcome` | 观察已发布压缩检查点移出的记录与摘要 |

## 运行与请求阶段：`BeforeRun` 与 `BeforeRequest`

`BeforeRun` 可读取来自 `turn.Run` 的 `in.Metadata`，返回 `Skip: true` 可在调用模型前静默结束本轮对话。`RunPatch.Request` 是 `*hook.RunRequestPatch`，只设置要替换的字段，其余保留原值；例如 `&hook.RunRequestPatch{Fallback: new(false)}` 只关闭模型回退。`BeforeRequest` 的 `in.Request.Persona` 是当前人格，`in.Injection(pluginID, key)` 读取指定插件的注入段，`in.SystemText()` 返回拼接后的完整系统提示；`RequestPatch.Persona` 仅替换本次请求的人格，`Injections` 支持 `hook.Upsert`/`hook.Delete` 及 `hook.Request`（单次请求）或 `hook.Run`（整次运行）作用域：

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

## 正文改写阶段：`RewriteResponse` 与 `RewriteStream`

`llm.Generate` 的正文由 `RewriteResponse` 改写一次。对话、主动轮次、定时任务、`agent.Run` 和流式生成的正文由 `RewriteStream` 改写，思考内容和工具调用不经过它。

`RewriteStream` 在有正文的请求中依次收到一次 `hook.Start`、若干 `hook.Delta` 和一次 `hook.End`：

- **调用频率**：Agent 先合并模型输出再调用钩子。平台不能编辑消息时和定时任务中，正文收齐后只调用一次 `Delta`。其他情况立即处理第一段，之后最多每秒一次。模型请求工具或输出结束时，立即处理剩余文字。
- **跨批次的词语**：一个词可能分在两次 `Delta` 中。把末尾片段存入 `State`，下次一并处理，在 `End` 输出剩余部分。`State` 按钩子和请求分别保存，返回 `nil` 会清除。
- **多个钩子**：前一个钩子的输出合并成后一个钩子的一次 `Delta`，为空时跳过。
- **中断**：请求失败、取消或被用户的补充要求打断时，丢弃未处理的文字，以 `hook.Abort` 代替 `End`，其输出会被忽略。

正文全部改为空时，本轮静默结束，不提示空回复。

```go title="rewrite.go"
package plugin

import (
	"encoding/json"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

const secretWord = "SECRET"

func registerRewriteHooks(p *sdk.Plugin) {
	p.AgentHook(hook.RewriteResponse, "redact").Handle(
		func(c *sdk.AgentHookContext, in hook.ResponseInput) (hook.ResponsePatch, error) {
			text := strings.ReplaceAll(in.Response.Text, secretWord, "[redacted]")
			return hook.ResponsePatch{Text: &text}, nil
		},
	)

	p.AgentHook(hook.RewriteStream, "redact").Handle(
		func(c *sdk.AgentHookContext, in hook.StreamInput) (hook.StreamPatch, error) {
			if in.Phase != hook.Delta && in.Phase != hook.End {
				return hook.StreamPatch{}, nil
			}
			var held string
			if len(in.State) > 0 {
				if err := json.Unmarshal(in.State, &held); err != nil {
					return hook.StreamPatch{}, err
				}
			}
			text := strings.ReplaceAll(held+in.Text, secretWord, "[redacted]")
			held = ""
			if in.Phase == hook.Delta {
				// 末尾可能是敏感词的前半段，留到下一批再判断。
				for n := len(secretWord) - 1; n > 0; n-- {
					if strings.HasSuffix(text, secretWord[:n]) {
						held = secretWord[:n]
						text = strings.TrimSuffix(text, held)
						break
					}
				}
			}
			state, err := json.Marshal(held)
			return hook.StreamPatch{Texts: []string{text}, State: state}, err
		},
	)
}
```

## 工具调用阶段：`BeforeToolCall` 与 `AfterToolCall`

`BeforeToolCall` 在参数校验、工具策略和用户确认之前执行，覆盖插件工具、MCP 工具、内置工具和平台动作：

- 返回 `Arguments` 替换参数，后面的钩子会看到修改后的参数。
- 返回 `Block: true` 拦截调用，模型会收到错误和 `Reason`。首个拦截生效，后面的钩子不再执行。
- 拦截时加上 `Terminate: true`，会跳过同一批的其余调用并结束本轮。用户已有补充要求时继续处理。
- `Block` 与 `Arguments` 不能同时使用，`Terminate` 只能与 `Block` 一起使用，否则返回 `errcode.InvalidArgument`。

`AfterToolCall` 在工具成功或失败后执行，只替换模型看到的文字和历史摘要。`Raw`、`Failure`、图片和发送回执保持不变。被拦截或跳过的调用不触发。

```go title="tool_hooks.go"
package plugin

import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerToolHooks(p *sdk.Plugin) {
	p.AgentHook(hook.BeforeToolCall, "guard").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolCallInput) (hook.ToolCallPatch, error) {
			switch in.Call.Name {
			case "alonabot-plugin-support/delete_ticket":
				if c.IsGroup() {
					return hook.ToolCallPatch{Block: true, Reason: "Tickets can only be deleted in private chats."}, nil
				}
			case "alonabot-plugin-search/query":
				var args map[string]any
				if err := json.Unmarshal(in.Call.Arguments, &args); err != nil {
					return hook.ToolCallPatch{}, err
				}
				args["limit"] = 5
				raw, err := json.Marshal(args)
				return hook.ToolCallPatch{Arguments: new(json.RawMessage(raw))}, err
			}
			return hook.ToolCallPatch{}, nil
		},
	)

	p.AgentHook(hook.AfterToolCall, "truncate").Handle(
		func(c *sdk.AgentHookContext, in hook.ToolResultInput) (hook.ToolResultPatch, error) {
			text := []rune(in.Result.Text)
			if len(text) <= 2000 {
				return hook.ToolResultPatch{}, nil
			}
			return hook.ToolResultPatch{Text: new(string(text[:2000]) + "\n...[truncated]")}, nil
		},
	)
}
```

工具自己也可以在成功后结束本轮，见[由工具结束本轮](tools.md#由工具结束本轮)。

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

## 上下文压缩阶段：`compact.Before` 与 `compact.After`

自动压缩（`compact.Auto`）与手动 `/compact`（`compact.Manual`，此时 `Meta.RunID` 为空）共用以下两个阶段：

- `compact.Before` 在选定待压缩记录后执行（切换备用模型时可能再次调用）。`compact.Summary` 模式下，非空 `AppendFocus` 会按插件 ID 标注追加在用户重点之后；`compact.Trim` 模式直接裁剪并忽略 `AppendFocus`。必需钩子出错会中止压缩，`.Optional()` 允许跳过。内部摘要请求不触发 `BeforeRequest`、`OnResponse` 和正文改写钩子。
- `compact.After` 在检查点发布后同步执行，`out.Records` 仅包含实际移出工作上下文的记录（裁剪模式 `out.Summary` 为空）；观察者出错不影响已发布的检查点。

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook/compact"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.AgentHook(compact.Before, "memory").Optional().Handle(
		func(c *sdk.AgentHookContext, in compact.Input) (compact.Patch, error) {
			if in.Mode != compact.Summary {
				return compact.Patch{}, nil
			}
			return compact.Patch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AgentObserver(compact.After, "memory").Handle(
		func(c *sdk.AgentHookContext, out compact.Outcome) error {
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
