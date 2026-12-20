---
title: Scheduled tasks
description: Run interval and cron tasks, and create user reminders.
---

Scheduled tasks can be fixed in code or created at runtime by users, such as reminders.

## Fixed tasks

```go
import "time"

	p.Every("cleanup", time.Hour).Handle(func(c *sdk.TaskContext) error {
		db, err := sqlitedb.Open(c)
		if err != nil {
			return err
		}
		_, err = db.ExecContext(c, "DELETE FROM todos WHERE done = 1")
		return err
	})
```

This runs hourly. The first argument is a task name, unique within the plugin.

Use cron for calendar times, with minute, hour, day, month, and weekday fields:

```go
	p.Cron("morning", "0 9 * * *").Timezone("Asia/Shanghai").Handle(morning)
```

This runs at 9 AM daily. The timezone defaults to UTC.

### Send from a scheduled task

Scheduled tasks have no current message session. Use `c.SendTo` to specify the destination:

```go
func morning(c *sdk.TaskContext) error {
	session := c.Config().String("notify_session")
	_, err := c.SendTo(session, message.Text("Good morning!"))
	return err
}
```

Save a session identifier from `c.Session()` during a command, or let owners provide one in configuration.

### Execution behavior

- The default task deadline is 15 minutes (`JOB_TIMEOUT`).
- A run is skipped if the previous run is still active.
- Runs missed while the bot was stopped are not replayed.

## User-created tasks

For reminders, users choose the time and content. Declare task arguments and register a Handler:

```go
import "github.com/AlonaBot/AlonaBot/sdk/task"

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

	// Run when due
	p.OnTask(remind).Handle(func(c *sdk.TaskContext, r Reminder) error {
		_, err := c.SendTo(r.Session, message.Text("Reminder: "+r.Text))
		return err
	})

	// Let the user create a reminder
	p.Command("remind").Handle(func(c *sdk.CommandContext, args RemindArgs) error {
		_, err := remind.At(c, time.Now().Add(10*time.Minute), Reminder{
			Session: c.Session(),
			Text:    args.Text,
		})
		if err != nil {
			return err
		}
		return c.Reply("I'll remind you in 10 minutes.")
	})

	return p
}
```

```text
> /remind take a break
I'll remind you in 10 minutes.
```

Ten minutes later:

```text
Reminder: take a break
```

`Reminder` stores the session SID, which includes the account instance. The task sends back to that session. Core persists tasks across restarts.

| Method | Action |
| --- | --- |
| `remind.At(c, time, args)` | Run once at a specific time |
| `remind.Every(c, interval, args)` | Repeat at an interval |
| `remind.Cron(c, expression, args)` | Run on a cron schedule |
| `remind.List(c)` | List created tasks |
| `remind.Cancel(c, key)` | Cancel a task |

All three creation methods return a task `key` for cancellation. Supply `task.Key("...")` to choose one. Creating a task with the same key replaces it:

```go
key := "daily:" + c.User()
_, err := remind.Cron(c, "0 9 * * *", r, task.Key(key), task.Timezone("Asia/Shanghai"))
```

Include the user identifier in user-selected names to avoid overwriting another user's task.

## Pause fixed tasks

```go
if err := task.Pause(c, "cleanup"); err != nil {
	return err
}
if err := task.Resume(c, "cleanup"); err != nil {
	return err
}
state, err := task.Status(c, "cleanup")  // state.Paused, state.NextAt
```

Pause state survives restarts, and pausing or resuming twice succeeds; while paused `state.NextAt` is nil, and `state.LastAt` is the last run during this Core run. Unknown task names return `NOT_FOUND`.

## Task rules

- A task key is at most 128 bytes, including any user and session identifiers you add.
- Use `task.Timezone` with `Cron`.
- Creating again with the same key replaces the rule and arguments, while a run in progress finishes; `Cancel` deletes the task and asks a run in progress to stop.
- Triggers missed while the plugin is offline, not started or paused are dropped rather than run late; expired one-time tasks are deleted.
- Task functions work only after the plugin is ready; calling them in `OnStart` or `OnReady` returns `FAILED_PRECONDITION`. Pass `c` inside Handlers.
- Task callbacks have no user or default session, so put the destination SID in the arguments. Argument types follow the same rules as services: package-level named types.

## Testing

Trigger a job directly to test dispatch. To test business logic, use the real cleanup handler and assert its result.

```go
func TestCleanup(t *testing.T) {
	p := sdk.NewPlugin()
	p.Every("cleanup", time.Hour).Handle(func(c *sdk.TaskContext) error { return nil })
	h := plugintest.New(t).Plugin(p).Start()
	result := h.Trigger(p, "cleanup")
	if len(result.Outcomes) != 1 {
		t.Fatalf("got %d outcomes, want 1", len(result.Outcomes))
	}
	for _, o := range result.Outcomes {
		if o.Err != nil {
			t.Fatal(o.Err)
		}
	}
}
```

For user-created tasks, use `h.TriggerTask(p, "remind", key)` with the key returned at creation.
