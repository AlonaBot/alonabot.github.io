---
title: AI 工具与人工确认
description: 注册可供 Agent 和插件调用的 AI 工具，控制可见性，以及校验动态操作与人工确认。
---

插件通过 `p.Tool(...)` 向 [Agent](../usage/agent.md) 和其他插件暴露结构化工具，完整工具名为 `插件ID/工具名`。工具策略（允许、确认、拒绝）按 [Profile](../usage/profiles.md) 生效，并可在 WebUI 中覆盖。

## 注册 AI 工具

每条工具登记由 `p.Tool(name)` 开始，必须以且仅以一次 `.Handle(...)` 结束。输入类型须编码为 JSON 对象：

```go title="register.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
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
		Access(tool.AccessPublic).
		Handle(func(_ *sdk.ToolContext, in LookupIn) (LookupOut, error) {
			return LookupOut{Summary: "Sunny in " + in.City}, nil
		})

	// 破坏性工具：默认人工确认、限定调用方白名单、校验群管理员权限并允许受控重入
	p.Tool("delete_ticket").Description("Permanently delete a support ticket").
		Effect(tool.Destructive).
		DefaultPolicy(tool.DefaultConfirm).
		Access(tool.AccessAllowlist, "@agent", "alonabot-plugin-support").
		Permission(permission.ChatAdmin).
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
| `Access(level, ids...)` | 调用方访问范围：`tool.AccessPrivate`（缺省）、`tool.AccessAllowlist`（至少填一个插件 ID）、`tool.AccessPublic` |
| `Permission(perm)` | 要求触发原始消息的 Actor 具备指定权限 |
| `Reentrant()` | 允许在 Core 访问与深度检查下受控重入 |
| `Visible(...)` | 控制工具是否向模型常驻暴露（见下节） |

## 控制工具可见性

Agent 启用工具搜索后，未调用 `.Visible(...)` 的工具默认延后加载，模型先通过 `ToolSearch` 按需检索再加载完整定义。

- 省略 `.Visible(...)`：延后可见（缺省）。
- `.Visible()`（无参）：常驻可见（**Always-visible Tool**），模型开场即看到完整定义。
- `.Visible(check)`：每次 `tool.List` 时按当前调用者与会话动态判定；返回 `false`、出错、超时或提供方休眠时退回延后可见。

`sdk/visible` 提供常用只读条件：`Private()`、`Group()`、`Has(perm)`、`FromAdapterIDs(ids...)`，并用 `Any(...)` / `All(...)` 组合；依赖插件自身状态时可手写 `sdk.VisibilityCheck`（避免在检查内调用 `tool.List`）：

```go title="visibility.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/visible"
)

type EmptyIn struct{}

type WeatherIn struct {
	City string `json:"city"`
}

func registerVisibleTools(p *sdk.Plugin) {
	// 始终向模型展示完整定义
	p.Tool("ping").Description("Check whether the service is reachable").
		Visible().
		Handle(func(_ *sdk.ToolContext, _ EmptyIn) (string, error) {
			return "pong", nil
		})

	// 仅在私聊或管理员调用时常驻，其余场景延后检索
	p.Tool("weather").Description("Query the weather of a city").
		Visible(visible.Any(visible.Private(), visible.Has(permission.Admin))).
		Handle(func(_ *sdk.ToolContext, in WeatherIn) (string, error) {
			return "Sunny in " + in.City, nil
		})

	// 基于插件自身状态自定义可见性检查
	cities := map[string]string{"telegram": "Tokyo"}
	p.Tool("default_city").Description("Look up the default city for this adapter").
		Visible(func(c *sdk.VisibilityContext) (bool, error) {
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
		raw, err := tool.Invoke(c, "weather/lookup", args)
		if errcode.Of(err) == errcode.PermissionDenied {
			return c.Reply("Tool execution was denied.")
		}
		if err != nil {
			return err
		}
		return c.Reply(string(raw))
	})
}
```

`tool.List`、`tool.Invoke`、`tool.Authorize` 和 `tool.RequireConfirmation` 均需在活跃 Handler 或其延续回调的上下文中调用。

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
