---
title: Agent Goals
description: Create durable objectives evaluated against verifiable conditions with sdk/agent/goal, custom evaluator models, deterministic checkers, and recovery policies.
---

`sdk/agent/goal` submits durable objectives to Agent that run iteratively and evaluate saved evidence after each run until met, impossible, or cancelled. Agent enforces ownership against the authenticated creator plugin ID.

| Function | Purpose |
| --- | --- |
| `goal.Create(ctx, req)` | Save a non-empty `Condition` and initial `Run` (`Run.Input` must pass `llm.Validate`) and schedule the first run |
| `goal.Get(ctx, id)` / `goal.List(ctx)` | Read one or all goals owned by the calling plugin |
| `goal.Pause(ctx, id)` / `goal.Resume(ctx, id)` | Cooperatively pause (retaining progress) or resume a goal |
| `goal.Cancel(ctx, id)` | Cancel the goal and stop in-flight work |

- **Status** (`goal.Status`): `goal.Pending`, `goal.Running`, `goal.Paused`, and terminal states `goal.Completed`, `goal.Failed`, `goal.Cancelled`.
- **Recovery policy** (`goal.RecoveryPolicy`): `goal.Manual` (default) pauses unfinished goals on restart until resumed; `goal.Automatic` is reserved for Agents that auto-resume goals on restart (unsupported Agents reject it).
- **Verdict** (`goal.Verdict`): `goal.Met`, `goal.NotMet` (feeds `Reason` into the next run), or `goal.Impossible`.

## Model evaluation and automatic recovery

When `Checker` is omitted, Agent evaluates the condition with a model. Set `EvaluatorModel` to use a separate reviewer model (empty reuses the run model), and select `RecoveryPolicy`:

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

## Deterministic checker and lifecycle management

To verify outcomes with deterministic code, register a checker during plugin construction via `p.AgentHook(goal.Checker, "id")` and pass its full target (`<plugin-id>/goal.checker.<id>`) in `CreateRequest.Checker`:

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

When you do not need durable multi-run state, use `agent.Run` / `agent.RunTurn` in [Agent SDK](agent-sdk.md) or [Calling Models](llm.md).
