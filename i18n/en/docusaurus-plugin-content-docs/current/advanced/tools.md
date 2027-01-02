---
title: AI Tools and Confirmation
description: Register AI tools for Agent and plugins, control visibility, and authorize dynamic operations with user confirmation.
---

Plugins expose structured tools to [Agent](../usage/agent.md) and other plugins via `p.Tool(...)`, addressed by `plugin_id/tool_name`. Tool policies (`allow`, `confirm`, `deny`) resolve per [Profile](../usage/profiles.md) and can be overridden in WebUI.

## Register an AI tool

Each tool starts with `p.Tool(name)`, must state who may call it with `.Permission(...)`, and must end with exactly one `.Handle(...)` call. The input type must encode as a JSON object:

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
	// Read-only public tool: allowed without confirmation by default
	p.Tool("lookup").Description("Query the weather of a city").
		Effect(tool.ReadOnly).
		DefaultPolicy(tool.DefaultAllow).
		Permission(caller.Any).
		Handle(func(_ *sdk.ToolContext, in LookupIn) (LookupOut, error) {
			return LookupOut{Summary: "Sunny in " + in.City}, nil
		})

	// Destructive tool: confirm by default, limit callers, require a chat admin, allow reentry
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

| Option | Purpose |
| --- | --- |
| `Description(text)` | Catalog description (1 to 1024 bytes) |
| `Effect(e)` | Side-effect level: `tool.Unspecified` (default), `tool.ReadOnly`, `tool.Write`, `tool.Destructive` |
| `DefaultPolicy(p)` | Policy without overrides: `tool.DefaultAllow` (default) or `tool.DefaultConfirm` (recommended for writes/deletes) |
| `Permission(cond)` | **Required.** Which callers are allowed, optionally with a permission the originating user must hold (see below) |
| `Reentrant()` | Permit controlled reentry subject to Core access and depth checks |
| `Visible(...)` | Control whether the tool's full schema is shown up front (see below) |

### Limit who can call a tool

`.Permission(...)` takes a condition from `sdk/permission/caller`. The plugin fails to start without it:

| Condition | Permitted callers |
| --- | --- |
| `caller.Any` | Every component |
| `caller.ID("@agent")` | The current Agent |
| `caller.ID("plugin-id")` | The named plugin |
| `caller.Self` | Core and the owning plugin |

- Add callers with `Or` and require user permissions with `And`: `caller.ID("@agent").And(permission.Admin)` means Agent calls the tool and the originating user is a bot administrator.
- Every `Or` branch must include a caller condition; `caller.ID("@agent").Or(permission.Admin)` is rejected.
- The owning plugin and Core always satisfy caller conditions. User permissions are still checked.

## Control tool visibility

When Agent tool search is enabled, tools that omit `.Visible(...)` are deferred by default: the model discovers them on demand via `search_tool`.

- Omit `.Visible(...)`: deferred loading (default).
- `.Visible()` (no arguments): **Always-visible Tool** shown to the model immediately.
- `.Visible(check)`: conditional check evaluated per `tool.List`; returning `false`, an error, a timeout, or a sleeping provider falls back to deferred loading.

Use `sdk/visible` helpers (`Private()`, `Group()`, `Has(perm)`, `FromAdapterIDs(ids...)`, and `Any(...)` to accept either) or write a read-only `sdk.Check` to require several conditions or read plugin state (do not call `tool.List` inside a check):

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
	// Always show the full definition up front
	p.Tool("ping").Description("Check whether the service is reachable").
		Permission(caller.Any).
		Visible().
		Handle(func(_ *sdk.ToolContext, _ EmptyIn) (string, error) {
			return "pong", nil
		})

	// Always visible in private chats or for bot admins; deferred elsewhere
	p.Tool("weather").Description("Query the weather of a city").
		Permission(caller.Any).
		Visible(visible.Any(visible.Private(), visible.Has(permission.Admin))).
		Handle(func(_ *sdk.ToolContext, in WeatherIn) (string, error) {
			return "Sunny in " + in.City, nil
		})

	// Custom visibility check backed by plugin state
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

## Call tools from a plugin

Call `tool.List(c)` to inspect tools available in the current chat, and `tool.Invoke(c, "plugin_id/tool", args)` to execute one under active policy. Denied policies or user rejections return `errcode.PermissionDenied`, confirmation timeouts return `errcode.DeadlineExceeded`, and platforms without button support return `errcode.Unsupported`:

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

`tool.Invoke` returns a `tool.Result`:

| Field | Description |
| --- | --- |
| `Content` | JSON returned by the tool, empty if there is no valid result |
| `Deliveries` | Platform receipts for messages the tool sent through its own context before returning, kept even if the tool fails. Includes sends to other chats and rejected or unknown outcomes, so check `Session` and `Status` |
| `Terminate` | The tool succeeded and asked to end the turn. The caller decides whether to do so |

`tool.List`, `tool.Invoke`, `tool.Authorize`, and `tool.RequireConfirmation` all require an active handler or continuation context.

## End the turn from a tool

After a tool runs, Agent normally sends another model request to interpret the result. A tool that has already delivered its result to the user, such as one that sends an image, can call `c.Terminate()` on success to save that request:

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

This takes effect only if every tool in the batch succeeds and asks to end the turn. A failed tool's request is discarded. Agent still processes pending follow-up input. Do not call it from lookup tools, or the model cannot interpret their results.

When a tool sends a message to the current chat with a context method such as `c.SendTo`, Agent does not report an empty response even if the model adds nothing. Package-level functions in `sdk/send` do not count.

## Require interactive confirmation

For dynamic operations (such as MCP tools or command actions) not registered as static `p.Tool` routes, integrate with Core policies and interactive approval using four functions:

- `tool.SyncOperations(ctx, ops)`: publish the full `[]tool.OperationSpec` list in `OnActivated` and whenever the catalog changes (undeclared operations default to allowed unless overridden).
- `tool.OperationPolicies(ctx)`: read effective policies for this component under the current Profile (including `tool.PolicyDeny`) to filter catalogs before execution.
- `tool.Authorize(c, operation, summary, effect)`: enforce policy (`allow` returns `nil`, `confirm` prompts with buttons, `deny` returns `errcode.PermissionDenied`).
- `tool.RequireConfirmation(c, operation, summary, effect)`: always prompt for approval even when policy is `allow`, while still rejecting `deny` before prompting. Include full paths and targets in `summary` before reading local files, and perform side effects only after it returns `nil`.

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
