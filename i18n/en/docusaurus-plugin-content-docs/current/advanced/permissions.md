---
title: Permissions and rules
description: Control who can invoke commands and when Handlers run.
---

Permissions control user access. Rules determine whether a Handler runs for a particular call.

## Permissions

```go
todo.Command("purge").Permission(permission.Admin).Handle(purge)
```

| Permission | Users |
| --- | --- |
| `permission.Anyone` | Everyone, including sources without a platform-verified identity |
| `permission.User` | All users; default for commands and text matchers |
| `permission.Admin` | Bot administrators in Core's `admins` setting |
| `permission.ChatAdmin` | Current group administrators or owners, as reported by the platform |

Use `Or` to accept either permission:

```go
todo.Command("purge").Permission(permission.Admin.Or(permission.ChatAdmin)).Handle(purge)
```

Use `And` to require both. Conditions can be nested. This command requires a bot administrator who also administers the current group:

```go
todo.Command("wipe").Permission(permission.Admin.And(permission.ChatAdmin)).Handle(wipe)
```

`a.Or(b).And(c)` means (a or b) and c. **`permission.Anyone.Or(...)` admits everyone.** When you build a condition from a list, start with the first actual permission.

A denied call skips the Handler without replying.

### Command group permissions

Commands inherit group permissions. A command's own declaration overrides the group:

```go
	admin := p.Group("todo-admin").Permission(permission.Admin)
	admin.Command("purge").Handle(purge)                          // Administrators
	admin.Command("stats").Permission(permission.User).Handle(stats)     // All users
```

### Permissions on other entry points

Every entry point uses `.Permission(...)`, with different conditions and defaults:

| Entry point | Default | Conditions |
| --- | --- | --- |
| Commands, text matchers | `permission.User` | `sdk/permission` |
| Buttons | `permission.Anyone` | `sdk/permission` |
| RPC | `caller.Self` | `sdk/permission/caller`, optionally with user permissions; see [Plugin collaboration](services.md#access-control-and-caller-identity) |
| AI tools | None; must be declared | `sdk/permission/caller`, optionally with user permissions; see [AI tools](tools.md#limit-who-can-call-a-tool) |
| HTTP endpoints | `request.OwnPage` | `sdk/permission/request`; see [Pages and HTTP endpoints](http.md#urls-authentication-and-admin-grants) |

For platform permissions, see [Telegram SDK](../platforms/telegram-sdk.md) and [OneBot 11 SDK](../platforms/onebot11-sdk.md).

### Check within a Handler

Use `c.Has` when a command behaves differently by identity:

```go
func list(c *sdk.CommandContext) error {
	if c.Has(permission.Admin) {
		return c.Reply("All users' items: ...")
	}
	return c.Reply("Your items: ...")
}
```

### Owner overrides

Owners can change command permissions or disable commands in WebUI. Code declarations provide defaults.

## Dynamic command availability

To let everyone use `/compact` in private chats but only group administrators see and use it in groups, use `AvailableWhen` to narrow access after the static permission check:

```go
func registerCompact(p *sdk.Plugin) {
    p.Command("compact").Permission(permission.User).
        AvailableWhen(func(c *sdk.CheckContext) (bool, error) {
            return c.IsPrivate() || c.Has(permission.ChatAdmin), nil
        }).
        Handle(func(c *sdk.CommandContext) error {
            return c.Reply("Compacted.")
        })
}
```

Core runs the check when listing commands for `/help` or a command query. A `false` result hides the command from that user. When a user types the command or an alias directly, Core checks again before dispatch. A `false` result denies execution without a reply.

`sdk.CheckContext` exposes only caller and session identity, with no event. Use `Rule` when you need the event: it filters events only at dispatch. Returning `false` silently skips the current Handler and lets other handlers continue, leaving the command list unchanged.

Native platform menus cannot vary by session, so they omit commands with `AvailableWhen`. The WebUI command policy page marks these commands as dynamically available.

## Rules

Rules return whether to handle a call and run before the Handler:

```go
p.OnMessage().Filter(event.MessageFilter{ToMe: true}).
    Handle(func(c *sdk.MessageContext) error {
        return c.Reply("You called?")
    })
```

| Built-in rule | Meaning |
| --- | --- |
| `rule.ToMe()` | Private message, mention, or reply to the bot |
| `rule.NotCommand()` | Message has not been handled as a command |
| `rule.Any(a, b)` | Either a or b passes |

All rules must pass when several are supplied:

```go
p.OnMessage().Rule(rule.ToMe(), rule.NotCommand()).Handle(chat)
```

### Custom rules

A rule has type `func(*sdk.RuleContext) (bool, error)`:

```go
func onlyGroups(c *sdk.RuleContext) (bool, error) {
    return c.IsGroup(), nil
}

func registerRollCall(p *sdk.Plugin, rollcall func(*sdk.CommandContext) error) {
    p.Command("rollcall").Rule(onlyGroups).Handle(rollcall)
}
```

Returning `false` skips this Handler. Other plugins can still process the message.

## Processing order

Core checks path commands first and runs text matchers only when no path matches. If propagation continues, Agent message handlers run before other message subscribers. Within a stage, lower `Priority` values run first. The default is 0.

```go
	p.OnMessage().Priority(-10).Handle(first)
```

An earlier Handler can stop subsequent processing:

```go
func first(c *sdk.MessageContext) error {
	c.StopPropagation()
	return nil
}
```
