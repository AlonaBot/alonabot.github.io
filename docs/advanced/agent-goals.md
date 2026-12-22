---
title: Agent 持久目标
description: 使用 sdk/agent/goal 创建按可验证条件验收的持久目标，配置模型评估、确定性检查器与重启恢复策略。
---

`sdk/agent/goal` 让插件向 Agent 提交持久目标，每轮运行后依据可验证条件验收，直至满足、判定不可达或被取消。Agent 根据已认证的调用插件 ID 校验目标所有权。

| 函数 | 说明 |
| --- | --- |
| `goal.Create(ctx, req)` | 保存非空 `Condition` 与初始 `Run`（`Run.Input` 须通过 `llm.Validate`）并调度首次运行 |
| `goal.Get(ctx, id)` / `goal.List(ctx)` | 查询当前插件创建的单个或全部目标 |
| `goal.Pause(ctx, id)` / `goal.Resume(ctx, id)` | 协作暂停（保留已确认进度）或恢复目标 |
| `goal.Cancel(ctx, id)` | 取消目标并停止当前运行 |

- **状态**（`goal.Status`）：`goal.Pending`、`goal.Running`、`goal.Paused`，以及终态 `goal.Completed`、`goal.Failed`、`goal.Cancelled`。
- **重启恢复策略**（`goal.RecoveryPolicy`）：缺省 `goal.Manual` 重启后暂停等待显式恢复；`goal.Automatic` 保留给支持自动续跑的 Agent 实现（不支持的 Agent 会拒绝该值）。
- **验收裁决**（`goal.Verdict`）：`goal.Met`（达成）、`goal.NotMet`（未达成，将 `Reason` 作为下轮指导）、`goal.Impossible`（证据表明不可达）。

## 模型评估与自动恢复策略

不指定 `Checker` 时，Agent 使用模型评估目标条件。可通过 `EvaluatorModel` 指定独立的评估模型（留空则复用运行模型），并通过 `RecoveryPolicy` 选择重启恢复策略：

```go title="model_eval.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/agent/goal"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/llm"
)

func startReviewedGoal(c *sdk.CommandContext, topic string) error {
	created, err := goal.Create(c, goal.CreateRequest{
		Condition: "Produce a three-point risk brief backed by tool outputs.",
		Run: agent.RunRequest{
			Input: llm.Request{
				Messages: []llm.Message{{
					Role: llm.RoleUser,
					Text: "Investigate release risks for: " + topic,
				}},
			},
		},
		EvaluatorModel: "strong-reviewer",
		RecoveryPolicy: goal.Automatic,
	})
	if errcode.Of(err) == errcode.Unsupported || errcode.Of(err) == errcode.InvalidArgument {
		return c.Reply("This Agent does not support automatic goal recovery.")
	}
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("Goal %s started (policy=%s, status=%s).",
		created.ID, created.RecoveryPolicy, created.Status))
}
```

## 确定性检查器与生命周期管理

需要用确定性代码验收结果时，在插件构建阶段通过 `p.AgentHook(goal.Checker, "id")` 注册检查服务，并在 `CreateRequest.Checker` 填入完整目标名（`<插件 ID>/goal.checker.<id>`）：

```go title="checker_and_lifecycle.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/agent"
	"github.com/AlonaBot/AlonaBot/sdk/agent/goal"
	"github.com/AlonaBot/AlonaBot/sdk/llm"
)

func registerGoalFeatures(p *sdk.Plugin) {
	p.AgentHook(goal.Checker, "invoice").Handle(
		func(c *sdk.AgentHookContext, in goal.CheckerInput) (goal.Evaluation, error) {
			if len(in.Runs) == 0 || in.Runs[len(in.Runs)-1].Text != "$42.00" {
				return goal.Evaluation{
					Verdict: goal.NotMet,
					Reason:  "The final total does not equal $42.00 yet.",
				}, nil
			}
			return goal.Evaluation{Verdict: goal.Met}, nil
		},
	)

	g := p.Group("goal")
	g.Command("start").Handle(func(c *sdk.CommandContext) error {
		created, err := goal.Create(c, goal.CreateRequest{
			Condition: "Return the verified invoice total.",
			Run: agent.RunRequest{
				Input: llm.Request{
					Messages: []llm.Message{{
						Role: llm.RoleUser,
						Text: "Sum the invoice line items and return only the final total.",
					}},
				},
			},
			Checker:        "alonabot-plugin-invoices/goal.checker.invoice",
			RecoveryPolicy: goal.Manual,
		})
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Goal %s created (status: %s).", created.ID, created.Status))
	})

	g.Command("status").Handle(func(c *sdk.CommandContext, id string) error {
		item, err := goal.Get(c, id)
		if err != nil {
			return err
		}
		verdict := "none"
		if item.LatestEvaluation != nil {
			verdict = string(item.LatestEvaluation.Verdict)
		}
		return c.Reply(fmt.Sprintf("Goal %s: %s (runs: %d, verdict: %s)", item.ID, item.Status, item.RunCount, verdict))
	})

	g.Command("list").Handle(func(c *sdk.CommandContext) error {
		items, err := goal.List(c)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Owned goals: %d", len(items)))
	})

	g.Command("pause").Handle(func(c *sdk.CommandContext, id string) error {
		item, err := goal.Pause(c, id)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Goal %s is now %s.", item.ID, item.Status))
	})

	g.Command("resume").Handle(func(c *sdk.CommandContext, id string) error {
		item, err := goal.Resume(c, id)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Goal %s is now %s.", item.ID, item.Status))
	})

	g.Command("cancel").Handle(func(c *sdk.CommandContext, id string) error {
		item, err := goal.Cancel(c, id)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("Goal %s is now %s.", item.ID, item.Status))
	})
}
```

不需要多轮持久化状态时，请使用 [Agent SDK](agent-sdk.md) 中的 `agent.Run` / `agent.RunTurn` 或[调用大模型](llm.md)。
