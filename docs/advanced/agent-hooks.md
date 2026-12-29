---
title: AI Hook
description: 使用 Plugin / SubPlugin 上的 10 个独立阶段方法在 Agent 运行、模型请求、正文改写、工具调用和上下文压缩阶段拦截或观察。
---

`Plugin` 与 `SubPlugin` 提供了 10 个按阶段拆分的独立 Agent 钩子与观察者方法，载荷与补丁类型由 `sdk/agent/hook` 及其子包 `sdk/agent/hook/compact` 定义。每项登记默认使用阶段名作为服务标识（如 `agent.hook.beforerequest`）；同一插件在同一阶段登记多个钩子时，用 `.ID("...")` 追加阶段内后缀（小写字母、数字、下划线或点号，完整服务名不超过 64 字节）。所有入口均支持 `.Priority(n)`（越小越先执行）与 `.Optional()`（调用出错时允许跳过）。回调接收 `*sdk.AgentHookContext`，可读取调用方、用户和会话信息。

| 注册入口 | 类型 | 输入 / 返回 | 用途 |
| --- | --- | --- | --- |
| `p.BeforeAgentRun()` | 修改 | `hook.RunInput` → `hook.RunPatch` | 修改运行请求、写入 Run 级提示注入或静默跳过本轮对话（`Skip: true`） |
| `p.BeforeAgentRequest()` | 修改 | `hook.RequestInput` → `hook.RequestPatch` | 读取人格与注入、替换单次请求的人格/模型/工具/消息、增删提示注入 |
| `p.RewriteAgentResponse()` | 修改 | `hook.ResponseInput` → `hook.ResponsePatch` | 改写一次性生成的正文 |
| `p.RewriteAgentStream()` | 修改 | `hook.StreamInput` → `hook.StreamPatch` | 在投递前改写流式正文 |
| `p.BeforeAgentToolCall()` | 修改 | `hook.ToolCallInput` → `hook.ToolCallPatch` | 修改工具参数，或拦截调用 |
| `p.AfterAgentToolCall()` | 修改 | `hook.ToolResultInput` → `hook.ToolResultPatch` | 改写模型看到的工具结果 |
| `p.OnAgentResponse()` | 观察 | `hook.ResponseOutcome` | 观察改写后的模型响应（含部分输出与失败） |
| `p.AfterAgentRun()` | 观察 | `hook.RunOutcome` | 观察完整运行步骤、投递结果、跳过状态与历史写入状态 |
| `p.BeforeAgentCompact()` | 修改 | `compact.Input` → `compact.Patch` | 在上下文摘要压缩前追加重点段落 |
| `p.AfterAgentCompact()` | 观察 | `compact.Outcome` | 观察已发布压缩检查点移出的记录与摘要 |

## 运行与请求阶段：`BeforeAgentRun` 与 `BeforeAgentRequest`

`InjectionChange.Scope` 控制有效期，`Position` 决定插入位置。稳定指令使用默认的 `hook.System`，随轮次变化的资料可用 `hook.Turn` 放在当前输入后、工具交互前，实时信息可用 `hook.RequestEnd` 放在最新工具结果后。后两种位置能保持系统提示稳定，便于模型服务复用缓存。

使用后两种位置前检查 `in.Meta.InjectionPositions`。Agent 未声明支持时，SDK 对指定这两种位置的 `hook.Upsert` 返回 `errcode.FailedPrecondition`。

`BeforeAgentRun` 可读取来自 `turn.Run` 的 `in.Metadata`，返回 `Skip: true` 可在调用模型前静默结束本轮对话。`RunPatch.Request` 是 `*hook.RunRequestPatch`，只设置要替换的字段，其余保留原值；例如 `&hook.RunRequestPatch{Fallback: new(false)}` 只关闭模型回退。`BeforeAgentRequest` 的 `in.Request.Persona` 是当前人格，`in.Injection(pluginID, key)` 读取指定插件的注入段，`in.SystemText()` 返回拼接后的完整系统提示；`RequestPatch.Persona` 仅替换本次请求的人格，`Injections` 支持 `hook.Upsert`/`hook.Delete` 及 `hook.Request`（单次请求）或 `hook.Run`（整次运行）作用域：

```go title="run_and_request.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerRunAndRequestHooks(p *sdk.Plugin) {
	p.BeforeAgentRun().Priority(-10).Handle(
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

	p.BeforeAgentRequest().ID("group_style").Handle(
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

## 正文改写阶段：`RewriteAgentResponse` 与 `RewriteAgentStream`

`llm.Generate` 的正文由 `RewriteAgentResponse` 改写一次。对话、主动轮次、定时任务、`agent.Run` 和流式生成的正文由 `RewriteAgentStream` 改写，思考内容和工具调用不经过它。

`RewriteAgentStream` 在有正文的请求中依次收到一次 `hook.Start`、若干 `hook.Delta` 和一次 `hook.End`：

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
	p.RewriteAgentResponse().Handle(
		func(c *sdk.AgentHookContext, in hook.ResponseInput) (hook.ResponsePatch, error) {
			text := strings.ReplaceAll(in.Response.Text, secretWord, "[redacted]")
			return hook.ResponsePatch{Text: &text}, nil
		},
	)

	p.RewriteAgentStream().Handle(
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

## 工具调用阶段：`BeforeAgentToolCall` 与 `AfterAgentToolCall`

`BeforeAgentToolCall` 在参数校验、工具策略和用户确认之前执行，覆盖插件工具、MCP 工具、内置工具和平台动作：

- 返回 `Arguments` 替换参数，后面的钩子会看到修改后的参数。
- 返回 `Block: true` 拦截调用，模型会收到错误和 `Reason`。首个拦截生效，后面的钩子不再执行。
- 拦截时加上 `Terminate: true`，会跳过同一批的其余调用并结束本轮。用户已有补充要求时继续处理。
- `Block` 与 `Arguments` 不能同时使用，`Terminate` 只能与 `Block` 一起使用，否则返回 `errcode.InvalidArgument`。

`AfterAgentToolCall` 在工具成功或失败后执行，只替换模型看到的文字和历史摘要。`Raw`、`Failure`、图片和发送回执保持不变。被拦截或跳过的调用不触发。

```go title="tool_hooks.go"
package plugin

import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerToolHooks(p *sdk.Plugin) {
	p.BeforeAgentToolCall().Handle(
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

	p.AfterAgentToolCall().Handle(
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

## 运行观察阶段：`OnAgentResponse` 与 `AfterAgentRun`

观察者不修改任何内容；某个观察者报错时 Agent 记录日志并继续通知后续观察者：

```go title="observers.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook"
)

func registerObservers(p *sdk.Plugin) {
	p.OnAgentResponse().Handle(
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

	p.AfterAgentRun().Handle(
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

## 上下文压缩阶段：`BeforeAgentCompact` 与 `AfterAgentCompact`

自动压缩（`compact.Auto`）与手动 `/compact`（`compact.Manual`，此时 `Meta.RunID` 为空）共用以下两个阶段：

- `BeforeAgentCompact` 在选定待压缩记录后执行（切换备用模型时可能再次调用）。`compact.Summary` 模式下，非空 `AppendFocus` 会按插件 ID 标注追加在用户重点之后；`compact.Trim` 模式直接裁剪并忽略 `AppendFocus`。必需钩子出错会中止压缩，`.Optional()` 允许跳过。内部摘要请求不触发 `BeforeAgentRequest`、`OnAgentResponse` 和正文改写钩子。
- `AfterAgentCompact` 在检查点发布后同步执行，`out.Records` 仅包含实际移出工作上下文的记录（裁剪模式 `out.Summary` 为空）；观察者出错不影响已发布的检查点。

```go title="compact.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent/hook/compact"
)

func registerCompactHooks(p *sdk.Plugin) {
	p.BeforeAgentCompact().Optional().Handle(
		func(c *sdk.AgentHookContext, in compact.Input) (compact.Patch, error) {
			if in.Mode != compact.Summary {
				return compact.Patch{}, nil
			}
			return compact.Patch{AppendFocus: "Preserve open questions and delivery paths."}, nil
		},
	)

	p.AfterAgentCompact().Handle(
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
