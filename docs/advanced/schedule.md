---
title: 定时任务
description: 按固定间隔或 cron 表达式运行，以及由用户创建的动态提醒任务。
---

定时任务分为写在代码里的固定任务，以及运行时动态创建、持久化的用户任务（如提醒）。

## 固定任务

使用 `p.Every` 按固定间隔运行，或用 `p.Cron` 按 5 段 cron 表达式（分 时 日 月 周，默认 UTC）运行；任务名在插件内唯一：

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

定时任务没有入站会话，不能调用 `c.Reply`，须用 `c.SendTo` 指定完整会话 SID。默认执行期限 15 分钟（`JOB_TIMEOUT`），上一次未完成时跳过本次，停机期间错过的触发不补跑。

## 用户创建的动态任务

先用 `task.Task[T](name)` 声明包级具名载荷类型，再在 `New()` 中用 `p.OnTask` 注册处理函数。Core 持久化任务实例，重启后继续生效：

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

	// 10 分钟后一次性提醒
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

	// 按固定间隔重复提醒（相同 key 会覆盖旧任务）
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

	// 按 cron 表达式每天早上 9 点提醒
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

	// 列出当前已创建的提醒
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

	// 按 key 取消提醒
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

| 方法 | 作用 |
| --- | --- |
| `remind.At(c, 时刻, 参数, opts...)` | 在指定时刻执行一次 |
| `remind.Every(c, 间隔, 参数, opts...)` | 按固定间隔重复执行（最短 1 秒） |
| `remind.Cron(c, 表达式, 参数, opts...)` | 按 5 段 cron 表达式执行，可加 `task.Timezone` |
| `remind.List(c)` | 按 `Key` 顺序返回全部 `[]task.Instance[Reminder]` |
| `remind.Cancel(c, key)` | 删除任务并取消正在运行的一轮 |

省略 `task.Key(...)` 时自动生成唯一 key；用户自定义名称时把 `c.User()` 拼进 key，避免不同用户互相覆盖。

## 暂停固定任务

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

恢复执行调用 `task.Resume(c, "cleanup")`。暂停状态在重启后保留；暂停期间 `state.NextAt` 为 `nil`，`state.LastAt` 记录本次 Core 运行的最近一次执行时间。未注册任务名返回 `errcode.NotFound`。

## 任务的规则

- 任务 key 最长 128 字节（UTF-8），包含拼接的用户与会话标识。
- `task.Timezone` 仅用于 `Cron`。
- 用相同 key 重新创建会替换规则与载荷，进行中的那一轮会继续跑完；`Cancel` 会删除任务并请求取消进行中的执行。
- 插件离线、未启动或暂停期间错过的触发不会补跑；过期的一次性任务会被自动清理。
- 任务 API 须在插件就绪后调用；在 `OnStart`、`OnReady` 中调用返回 `errcode.FailedPrecondition`。
- 任务回调没有默认会话和用户，须把目标 SID 放入包级具名载荷结构体。

## 测试 {#测试}

使用 `h.Trigger` 触发固定任务，使用 `h.TriggerTask` 触发用户创建的动态任务：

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

	// 1. 触发固定任务
	fixed := h.Trigger(p, "cleanup")
	if len(fixed.Outcomes) != 1 || fixed.Outcomes[0].Err != nil {
		t.Fatalf("fixed task failed: %+v", fixed.Outcomes)
	}

	// 2. 通过命令创建动态任务，再按 taskName 和 key 立即触发
	h.Text(chat, alice, "/water").RequireReply(t, "Hourly reminder set: water:plugintest:alice")
	dynamic := h.TriggerTask(p, "remind", "water:plugintest:alice")
	dynamic.RequireReply(t, "Reminder: Drink water")
}
```
