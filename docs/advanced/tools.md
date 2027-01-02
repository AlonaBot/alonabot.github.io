---
title: AI 工具与人工确认
description: 注册可供 Agent 和插件调用的 AI 工具，控制可见性，以及校验动态操作与人工确认。
---

插件通过 `p.Tool(...)` 向 [Agent](../usage/agent.md) 和其他插件暴露结构化工具，完整工具名为 `插件ID/工具名`。工具策略（允许、确认、拒绝）按 [Profile](../usage/profiles.md) 生效，并可在 WebUI 中覆盖。

## 注册 AI 工具

每条工具登记由 `p.Tool(name)` 开始，必须用 `.Permission(...)` 写明谁能调用，并以且仅以一次 `.Handle(...)` 结束。输入类型须编码为 JSON 对象：

```go title="register.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/tool"
)

type LookupIn struct {
	City string `json:"city"`
}

type LookupOut struct {
	Summary string `json:"summary"`
}

type DeleteTicketIn struct {
	TicketID string `json:"ticket_id"`
}

type DeleteTicketOut struct {
	Deleted bool `json:"deleted"`
}

func registerTools(p *sdk.Plugin) {
	// 只读公开工具：默认允许直接执行
	p.Tool("lookup").Description("Query the weather of a city").
		Effect(tool.ReadOnly).
		DefaultPolicy(tool.DefaultAllow).
		Permission(caller.Any).
		Handle(func(_ *sdk.ToolContext, in LookupIn) (LookupOut, error) {
			return LookupOut{Summary: "Sunny in " + in.City}, nil
		})

	// 破坏性工具：默认人工确认、限定调用方、要求群管理员触发并允许受控重入
	p.Tool("delete_ticket").Description("Permanently delete a support ticket").
		Effect(tool.Destructive).
		DefaultPolicy(tool.DefaultConfirm).
		Permission(caller.ID("@agent").Or(caller.ID("alonabot-plugin-support")).And(permission.ChatAdmin)).
		Reentrant().
		Handle(func(_ *sdk.ToolContext, in DeleteTicketIn) (DeleteTicketOut, error) {
			return DeleteTicketOut{Deleted: in.TicketID != ""}, nil
		})
}
```

| 选项 | 说明 |
| --- | --- |
| `Description(text)` | 工具目录说明（1～1024 字节） |
| `Effect(e)` | 副作用级别：`tool.Unspecified`（缺省）、`tool.ReadOnly`、`tool.Write`、`tool.Destructive` |
| `DefaultPolicy(p)` | 无策略覆盖时的缺省动作：`tool.DefaultAllow`（缺省）或 `tool.DefaultConfirm`（写入/删除工具推荐） |
| `Permission(cond)` | **必填**，允许哪些调用方，可再要求触发消息的用户具备权限（见下节） |
| `Reentrant()` | 允许在 Core 访问与深度检查下受控重入 |
| `Visible(...)` | 控制工具是否向模型常驻暴露（见下节） |

### 限制谁能调用

`.Permission(...)` 接受 `sdk/permission/caller` 的条件，省略时插件无法启动：

| 条件 | 允许的调用方 |
| --- | --- |
| `caller.Any` | 所有组件 |
| `caller.ID("@agent")` | 当前 Agent |
| `caller.ID("插件ID")` | 指定插件 |
| `caller.Self` | Core 与本插件 |

- 用 `Or` 增加调用方，用 `And` 追加用户权限：`caller.ID("@agent").And(permission.Admin)` 表示由 Agent 调用，且触发消息的用户是机器人管理员。
- `Or` 的每个分支都要含调用方条件，`caller.ID("@agent").Or(permission.Admin)` 会被拒绝。
- 本插件和 Core 始终满足调用方条件，用户权限仍会检查。

## 控制工具可见性

Agent 启用工具搜索后，未调用 `.Visible(...)` 的工具默认延后加载，模型先通过 `search_tool` 按需检索再加载完整定义。

- 省略 `.Visible(...)`：延后可见（缺省）。
- `.Visible()`（无参）：常驻可见（**Always-visible Tool**），模型开场即看到完整定义。
- `.Visible(check)`：每次 `tool.List` 时按当前调用者与会话动态判定；返回 `false`、出错、超时或提供方休眠时退回延后可见。

`sdk/visible` 提供常用只读条件：`Private()`、`Group()`、`Has(perm)`、`FromAdapterIDs(ids...)`，用 `Any(...)` 表示满足其一；需要同时满足多项或依赖插件自身状态时手写 `sdk.Check`（避免在检查内调用 `tool.List`）：

```go title="visibility.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/visible"
)

type EmptyIn struct{}

type WeatherIn struct {
	City string `json:"city"`
}

func registerVisibleTools(p *sdk.Plugin) {
	// 始终向模型展示完整定义
	p.Tool("ping").Description("Check whether the service is reachable").
		Permission(caller.Any).
		Visible().
		Handle(func(_ *sdk.ToolContext, _ EmptyIn) (string, error) {
			return "pong", nil
		})

	// 仅在私聊或管理员调用时常驻，其余场景延后检索
	p.Tool("weather").Description("Query the weather of a city").
		Permission(caller.Any).
		Visible(visible.Any(visible.Private(), visible.Has(permission.Admin))).
		Handle(func(_ *sdk.ToolContext, in WeatherIn) (string, error) {
			return "Sunny in " + in.City, nil
		})

	// 基于插件自身状态自定义可见性检查
	cities := map[string]string{"telegram": "Tokyo"}
	p.Tool("default_city").Description("Look up the default city for this adapter").
		Permission(caller.Any).
		Visible(func(c *sdk.CheckContext) (bool, error) {
			return cities[c.AdapterID()] != "", nil
		}).
		Handle(func(c *sdk.ToolContext, _ EmptyIn) (string, error) {
			if city := cities[c.AdapterID()]; city != "" {
				return city, nil
			}
			return "No default city configured.", nil
		})
}
```

## 在插件里调用工具

插件可通过 `tool.List(c)` 查询当前会话可见的工具列表，并通过 `tool.Invoke(c, "插件ID/工具名", args)` 按策略调用（策略为拒绝或用户点拒绝返回 `errcode.PermissionDenied`，超时返回 `errcode.DeadlineExceeded`，平台不支持按钮确认返回 `errcode.Unsupported`）：

```go title="invoke.go"
package plugin

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/tool"
)

func registerToolCaller(p *sdk.Plugin) {
	p.Command("tools").Handle(func(c *sdk.CommandContext) error {
		items, err := tool.List(c)
		if err != nil {
			return err
		}
		lines := make([]string, 0, len(items))
		for _, item := range items {
			lines = append(lines, fmt.Sprintf("%s [%s] always=%v", item.Name, item.Policy, item.AlwaysVisible))
		}
		return c.Reply(strings.Join(lines, "\n"))
	})

	p.Command("weather-tool").Handle(func(c *sdk.CommandContext, city string) error {
		args, err := json.Marshal(map[string]string{"city": city})
		if err != nil {
			return err
		}
		result, err := tool.Invoke(c, "weather/lookup", args)
		if errcode.Of(err) == errcode.PermissionDenied {
			return c.Reply("Tool execution was denied.")
		}
		if err != nil {
			return err
		}
		return c.Reply(string(result.Content))
	})
}
```

`tool.Invoke` 返回 `tool.Result`：

| 字段 | 说明 |
| --- | --- |
| `Content` | 工具返回的 JSON，没有有效结果时为空 |
| `Deliveries` | 工具在返回前用自己的上下文发送消息的平台回执，工具报错时仍保留。包含发到其他会话、被拒绝和结果未知的发送，按 `Session` 和 `Status` 判断 |
| `Terminate` | 工具成功后要求结束本轮，是否照做由调用方决定 |

`tool.List`、`tool.Invoke`、`tool.Authorize` 和 `tool.RequireConfirmation` 均需在活跃 Handler 或其延续回调的上下文中调用。

## 由工具结束本轮

工具执行后，Agent 默认会再请求一次模型来解读结果。已经把结果直接发给用户的工具（如发图）可以在成功时调用 `c.Terminate()`，省去这次请求：

```go title="terminate.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
)

type ChartIn struct {
	URL string `json:"url"`
}

type ChartOut struct {
	Sent bool `json:"sent"`
}

func registerChart(p *sdk.Plugin) {
	p.Tool("chart").Description("Send a chart to the current chat").
		Permission(caller.ID("@agent")).
		Handle(func(c *sdk.ToolContext, in ChartIn) (ChartOut, error) {
			receipt, err := c.SendTo(c.Session(), message.ImageURL(in.URL))
			if err != nil || receipt.Status != message.SendAccepted {
				return ChartOut{}, err
			}
			return ChartOut{Sent: true}, c.Terminate()
		})
}
```

同一批工具须全部成功且都要求结束才生效，工具失败时请求作废。用户已有补充要求时，Agent 会继续处理。查询类工具不要调用它，否则模型无法解读结果。

工具用 `c.SendTo` 等上下文方法把消息发到当前会话后，即使模型没有再回复，Agent 也不会提示空回复。`sdk/send` 的包级函数不计入。

## 需要人工确认

当插件拥有动态操作目录（如 MCP 工具、内部命令操作）而非静态 `p.Tool` 路由时，使用以下四个 API 接入 Core 工具策略与交互确认：

- `tool.SyncOperations(ctx, ops)`：在 `OnActivated` 及目录变化时上报完整 `[]tool.OperationSpec`（未声明前 Core 默认允许，除非存在策略覆盖）。
- `tool.OperationPolicies(ctx)`：查询本组件各操作在当前 Profile 下的生效策略（含 `tool.PolicyDeny`），便于先过滤再执行。
- `tool.Authorize(c, operation, summary, effect)`：按当前策略校验（`allow` 直接返回 `nil`，`confirm` 发带按钮的确认提示，`deny` 返回 `errcode.PermissionDenied`）。
- `tool.RequireConfirmation(c, operation, summary, effect)`：即使策略为 `allow` 也强制发起交互确认；策略为 `deny` 时仍直接拒绝。读取待审批的本地文件前应在 `summary` 中写明完整路径与目标，确认成功后再执行副作用。

```go title="confirm.go"
package plugin

import (
	"context"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/tool"
)

func registerOperations(p *sdk.Plugin) {
	p.OnActivated(func(ctx context.Context) {
		err := tool.SyncOperations(ctx, []tool.OperationSpec{
			{Name: "todo.clear", DefaultPolicy: tool.DefaultConfirm, Effect: tool.Destructive},
			{Name: "reports/publish", DefaultPolicy: tool.DefaultAllow, Effect: tool.Write},
		})
		if err != nil {
			slog.Warn("sync operations failed", "error", err)
		}
	})

	p.Command("clear").Handle(func(c *sdk.CommandContext) error {
		policies, err := tool.OperationPolicies(c)
		if err != nil {
			return err
		}
		if policies["todo.clear"] == tool.PolicyDeny {
			return c.Reply("Clearing to-do items is disabled by policy.")
		}
		if err := tool.Authorize(c, "todo.clear", "Clear completed to-do items", tool.Destructive); err != nil {
			return err
		}
		return c.Reply("Completed items cleared.")
	})

	p.Command("publish").Handle(func(c *sdk.CommandContext) error {
		if err := tool.RequireConfirmation(c, "reports/publish", "Publish the monthly report", tool.Write); err != nil {
			return err
		}
		return c.Reply("Monthly report published.")
	})
}
```
