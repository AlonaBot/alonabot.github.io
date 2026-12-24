---
title: AI Hook
description: 使用 sdk/agent/hook 在 Agent 运行、模型请求和上下文压缩的 6 个阶段拦截或观察。
---

`sdk/agent/hook` 及其子包 `compact` 定义了 6 个 Agent 执行阶段：修改型 Hook 用 `p.AgentHook(phase, id)` 注册，只读观察者用 `p.AgentObserver(phase, id)` 注册。`id` 须为稳定的非空标识（小写字母、数字、下划线或点号），支持 `.Priority(n)`（越小越先执行）与 `.Optional()`（调用出错时允许跳过）。回调接收 `*sdk.AgentHookContext`，可读取调用方、用户和会话信息。

| 阶段 | 注册入口 | 输入 / 返回 | 用途 |
| --- | --- | --- | --- |
| `hook.BeforeRun` | `p.AgentHook` | `RunInput` → `RunPatch` | 修改运行请求、写入 Run 级提示注入或静默跳过本轮对话（`Skip: true`） |
| `hook.BeforeRequest` | `p.AgentHook` | `RequestInput` → `RequestPatch` | 读取人格与注入、替换单次请求的人格/模型/工具/消息、增删提示注入 |
| `hook.OnResponse` | `p.AgentObserver` | `ResponseOutcome` | 观察模型响应（含部分输出与失败） |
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

- `compact.Before` 在选定待压缩记录后执行（切换备用模型时可能再次调用）。`compact.Summary` 模式下，非空 `AppendFocus` 会按插件 ID 标注追加在用户重点之后；`compact.Trim` 模式直接裁剪并忽略 `AppendFocus`。必需钩子出错会中止压缩，`.Optional()` 允许跳过。内部摘要请求不触发 `BeforeRequest` 和 `OnResponse`。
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
