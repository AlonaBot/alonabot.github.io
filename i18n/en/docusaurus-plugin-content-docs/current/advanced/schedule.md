---
title: Scheduled tasks
description: Run fixed interval and cron jobs, and manage persistent user-created tasks.
---

Scheduled tasks come in two forms: fixed jobs declared in code, and dynamic tasks created at runtime (such as user reminders).

## Fixed tasks

Register interval jobs with `p.Every` and 5-field cron jobs (minute, hour, day, month, weekday; UTC by default) with `p.Cron`. Job names must be unique within a plugin:

```go
package plugin

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/sqlitedb"
)

func registerJobs(p *sdk.Plugin) {
	p.Every("cleanup", time.Hour).Handle(func(c *sdk.TaskContext) error {
		db, err := sqlitedb.Open(c)
		if err != nil {
			return err
		}
		_, err = db.ExecContext(c, "DELETE FROM todos WHERE done = 1")
		return err
	})

	p.Cron("morning", "0 9 * * *").Timezone("Asia/Shanghai").Handle(func(c *sdk.TaskContext) error {
		session := c.Config().String("notify_session")
		_, err := c.SendTo(session, message.Text("Good morning!"))
		return err
	})
}
```

Scheduled tasks have no inbound conversation, so use `c.SendTo` with a full conversation SID instead of `c.Reply`. Default execution timeout is 15 minutes (`JOB_TIMEOUT`), overlapping ticks are skipped, and ticks missed while stopped are not replayed.

## User-created tasks

Declare a package-level named payload type with `task.Task[T](name)` and register its handler via `p.OnTask`. Core persists task instances across restarts:

```go
package plugin

import (
	"fmt"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/task"
)

type Reminder struct {
	Session string `json:"session"`
	Text    string `json:"text"`
}

type RemindArgs struct {
	Text string `arg:"text,raw"`
}

var remind = task.Task[Reminder]("remind")

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	p.OnTask(remind).Handle(func(c *sdk.TaskContext, r Reminder) error {
		_, err := c.SendTo(r.Session, message.Text("Reminder: "+r.Text))
		return err
	})

	// One-shot reminder in 10 minutes
	p.Command("remind").Handle(func(c *sdk.CommandContext, args RemindArgs) error {
		key, err := remind.At(c, time.Now().Add(10*time.Minute), Reminder{
			Session: c.Session(),
			Text:    args.Text,
		})
		if err != nil {
			return err
		}
		return c.Reply("Scheduled reminder: " + key)
	})

	// Repeating interval reminder (same key replaces existing instance)
	p.Command("water").Handle(func(c *sdk.CommandContext) error {
		key := "water:" + c.User()
		_, err := remind.Every(c, time.Hour, Reminder{
			Session: c.Session(),
			Text:    "Drink water",
		}, task.Key(key))
		if err != nil {
			return err
		}
		return c.Reply("Hourly reminder set: " + key)
	})

	// Daily cron reminder at 09:00 Asia/Shanghai
	p.Command("daily").Handle(func(c *sdk.CommandContext, args RemindArgs) error {
		key := "daily:" + c.User()
		_, err := remind.Cron(c, "0 9 * * *", Reminder{
			Session: c.Session(),
			Text:    args.Text,
		}, task.Key(key), task.Timezone("Asia/Shanghai"))
		if err != nil {
			return err
		}
		return c.Reply("Daily reminder set: " + key)
	})

	// List scheduled reminders
	p.Command("reminders").Handle(func(c *sdk.CommandContext) error {
		items, err := remind.List(c)
		if err != nil {
			return err
		}
		if len(items) == 0 {
			return c.Reply("No active reminders.")
		}
		lines := make([]string, 0, len(items))
		for _, item := range items {
			lines = append(lines, fmt.Sprintf("%s: %s", item.Key, item.Args.Text))
		}
		return c.Reply(strings.Join(lines, "\n"))
	})

	// Cancel a reminder by key
	p.Command("unremind").Handle(func(c *sdk.CommandContext, key string) error {
		err := remind.Cancel(c, key)
		if errcode.Of(err) == errcode.NotFound {
			return c.Reply("Reminder not found.")
		}
		if err != nil {
			return err
		}
		return c.Reply("Cancelled: " + key)
	})

	return p
}
```

| Method | Action |
| --- | --- |
| `remind.At(c, when, args, opts...)` | Run once at `when` |
| `remind.Every(c, interval, args, opts...)` | Repeat at `interval` (at least 1s) |
| `remind.Cron(c, expr, args, opts...)` | Run on a 5-field cron schedule (accepts `task.Timezone`) |
| `remind.List(c)` | Return all `[]task.Instance[Reminder]` in key order |
| `remind.Cancel(c, key)` | Delete the instance and cancel any in-flight run |

Omitting `task.Key(...)` generates a unique key. Prefix user-chosen keys with `c.User()` so users cannot overwrite each other's tasks.

## Pause fixed tasks

```go
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/task"
)

func pauseCleanup(c *sdk.CommandContext) error {
	if err := task.Pause(c, "cleanup"); err != nil {
		return err
	}
	state, err := task.Status(c, "cleanup")
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("paused=%v next=%v", state.Paused, state.NextAt))
}
```

Call `task.Resume(c, "cleanup")` to resume. Pause state survives restarts; while paused `state.NextAt` is `nil` and `state.LastAt` tracks the last run in the current Core process. Unknown job names return `errcode.NotFound`.

## Task rules

- Keys are at most 128 UTF-8 bytes including any user or session prefixes.
- `task.Timezone` applies only to `Cron`.
- Scheduling with an existing key replaces the trigger and payload while an in-flight run finishes; `Cancel` deletes the task and signals cancellation to any active run.
- Ticks missed while offline, stopped, or paused are dropped; expired one-shot tasks are deleted.
- Task functions require an active plugin; calling them in `OnStart` or `OnReady` returns `errcode.FailedPrecondition`.
- Task handlers have no default conversation or user; store target SIDs in a package-level named payload struct.

## Testing {#testing}

Trigger fixed jobs with `h.Trigger` and user-created dynamic tasks with `h.TriggerTask`:

```go
package plugin

import (
	"testing"
	"time"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
)

func TestTasks(t *testing.T) {
	p := New()
	p.Every("cleanup", time.Hour).Handle(func(c *sdk.TaskContext) error { return nil })

	h := plugintest.New(t).Plugin(p).Start()
	alice := plugintest.User{ID: "alice"}
	chat := plugintest.Private(alice.ID)

	// 1. Trigger a fixed job
	fixed := h.Trigger(p, "cleanup")
	if len(fixed.Outcomes) != 1 || fixed.Outcomes[0].Err != nil {
		t.Fatalf("fixed task failed: %+v", fixed.Outcomes)
	}

	// 2. Create a dynamic task via command, then trigger it by taskName and key
	h.Text(chat, alice, "/water").RequireReply(t, "Hourly reminder set: water:plugintest:alice")
	dynamic := h.TriggerTask(p, "remind", "water:plugintest:alice")
	dynamic.RequireReply(t, "Reminder: Drink water")
}
```
