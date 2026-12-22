---
title: Commands and arguments
description: Register commands, bind arguments, and configure aliases, groups, and permissions.
---

Add `/todo add` and `/todo list` to the todo plugin. The [storage](storage.md) chapter adds a database later.

## Commands with arguments

```go title="plugin.go"
package plugin

import "github.com/AlonaBot/AlonaBot/sdk"

type AddArgs struct {
	Text string `arg:"text,raw"`
}

func add(c *sdk.CommandContext, args AddArgs) error {
	return c.Reply("Added: " + args.Text)
}

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	todo := p.Group("todo")
	todo.Command("add").Description("Add a to-do item").Handle(add)
	todo.Command("list").Description("List to-do items").
		Handle(func(c *sdk.CommandContext) error {
			return c.Reply("Nothing to do.")
		})

	return p
}
```

```text
> /todo add buy milk
Added: buy milk
> /todo list
Nothing to do.
```

`p.Group("todo")` creates a command group. Its `add` and `list` commands map to `/todo add` and `/todo list`.

## Argument binding

The SDK generates argument declarations from the Handler signature. Core parses the command against those declarations, and the SDK passes the results to the Handler. Declare arguments individually in the signature or together in a struct.

### Bind function parameters

The SDK provides the first parameter, `*sdk.CommandContext`, with the current user, session, and reply methods. Subsequent parameters bind command input in order. Their types determine parsing:

| Go type | Bound input |
| --- | --- |
| `string` | One text argument |
| `int`, `int64`, `float64`, `bool` | A number or boolean of the corresponding type |
| `sdk.UserID` | A user mention |
| `*message.ImageSegment` | An image segment |
| `message.Chain` | The remaining message chain, including text and images |

For example, `number int` binds a number, while `sdk.UserID` and `*message.ImageSegment` bind a mention and an attached image:

```go
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerParamCommands(todo *sdk.CommandGroup) {
	todo.Command("done").Description("Mark an item as done").
		Handle(func(c *sdk.CommandContext, number int) error {
			return c.Reply(fmt.Sprintf("Item %d done.", number))
		})

	todo.Command("assign").Description("Assign a task with an attached photo").
		Handle(func(c *sdk.CommandContext, target sdk.UserID, photo *message.ImageSegment) error {
			return c.Reply(fmt.Sprintf("Assigned to %s (caption: %s)", target, photo.Caption))
		})
}
```

```text
> /todo done 2
Item 2 done.
```

A `string` parameter normally consumes one word. In `add`, the `arg:"text,raw"` tag fixes the name as `text` and binds the remaining input to `args.Text`, preserving spaces in `buy milk`.

If a required argument is missing or parsing fails, Core replies with command usage and skips the Handler.

### Bind a struct

A struct groups argument declarations into fields. This suits commands with many arguments or tags for names, defaults, and raw input. The SDK fills fields in declaration order and passes the struct to the Handler:

```go
type ListArgs struct {
	Page  int  `arg:"page" default:"1"`
	Limit *int `arg:"limit"` // nil when omitted
}

func list(c *sdk.CommandContext, args ListArgs) error {
	limit := 20
	if args.Limit != nil {
		limit = *args.Limit
	}
	return c.Reply(fmt.Sprintf("Page %d (limit %d)", args.Page, limit))
}
```

Register `todo.Command("list").Handle(list)` in `New`. `Page` uses `default:"1"` when omitted, while the pointer `*int` distinguishes an omitted `Limit` from zero:

```text
> /todo list
Page 1 (limit 20)
> /todo list 3 50
Page 3 (limit 50)
```

| Field declaration | Binding |
| --- | --- |
| `Page int` | Required integer; its name defaults to `page`, derived from the field name |
| `Page int` with `arg:"page" default:"1"` | Uses `1` when omitted |
| `Page *int` with `arg:"page"` | Optional integer; `nil` when omitted |
| `Text string` with `arg:"text,raw"` | The last field receives the remaining source text |

Export fields and declare them in input order. Choose a pointer field for an optional value or a `default` tag for a default value. With struct binding, the Handler accepts only this struct after `*sdk.CommandContext`; fields declare names, defaults, and raw behavior.

## Aliases

```go
	todo.Command("add").Alias("remember").Handle(add)
```

Aliases specify the full command. Here, `/remember buy milk` works like `/todo add buy milk`.

## Command permissions

Commands are available to all users by default. Restrict them with `Permission`:

```go
	todo.Command("clear").Permission(permission.Admin).Handle(clear)
```

| Declaration | Allowed users |
| --- | --- |
| `permission.User` | Everyone (default) |
| `permission.Admin` | Bot administrators |
| `permission.ChatAdmin` | Administrators of the current group |
| `permission.Admin.Or(permission.ChatAdmin)` | Either group |

The Handler is skipped when the user lacks permission. In terminal chat, you are a bot administrator. See [Permissions and rules](../advanced/permissions.md) for more combinations.

## Command descriptions

`Description` appears in the `/help` command list. Write it in English. To display Chinese, add translations by command in `i18n/zh-CN.json`:

```json title="i18n/zh-CN.json"
{
  "commands": {
    "todo add": { "description": "添加一条待办" },
    "todo list": { "description": "列出待办" }
  }
}
```

## Platform command menus

Add `.Menu()` to root commands that should appear in a platform menu:

```go
p.Command("ping").Description("Check the bot").Menu().Handle(func(c *sdk.CommandContext) error {
    return c.Reply("pong")
})
```

Core synchronizes menus according to account configuration. Menu descriptions use the language file translations.

Menus include only single-word root commands marked with `.Menu()`, filtered for each chat by its profile, plugin switch, permissions and the `/` prefix. Command names must match `^[a-z0-9_]{1,32}$`, and descriptions are 1 to 256 characters.

### Manage menus yourself

Among the official adapters, Telegram supports per-chat menus. Set `auto_sync_commands` to `false` on the Telegram account. When the plugin receives `event.CommandMenuReady` for a chat, it writes the whole menu with `sdk/command`:

```go
import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/command"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerCustomMenu(p *sdk.Plugin) {
	p.OnAccount(event.CommandMenuReady).Handle(func(c *sdk.AccountContext, ready *message.CommandMenuReadyPayload) error {
		if ready.ChatID == "" {
			return nil
		}
		return command.SetMenu(c, ready.AdapterInstanceID, command.Menu{
			Scope:    command.Scope{Type: command.MenuChat, ChatID: ready.ChatID},
			Commands: []command.Item{{Name: "hello", Description: "Say hello"}},
		})
	})
}
```

An empty `ready.ChatID` signals account-level readiness. To write a menu for a chat, pass the non-empty `ready.ChatID` directly as `Scope.ChatID`. It is a type-qualified chat ID such as `group:-100123456`. Topics in the same chat share a menu. Besides `command.MenuChat`, scopes include `command.MenuAdministrators` and `command.MenuMember` with a `UserID`. Each menu holds at most 100 entries. Set each language through `LanguageCode`, where an empty string is the default language.

| Function | Purpose |
| --- | --- |
| `command.SetMenu` | Write the whole menu for one location |
| `command.GetMenu` | Read the platform's current menu |
| `command.DeleteMenu` | Delete the menu at one location |
| `command.MenuStatus` | Mode, readiness and the latest error |
| `command.SyncMenu` | Resynchronize; use it after external edits or a failed mode switch |

Reading, checking status, deleting, and resynchronizing a chat menu:

```go
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/command"
)

func inspectAndResetMenu(c *sdk.CommandContext, instanceID, chatID string) error {
	scope := command.Scope{Type: command.MenuChat, ChatID: chatID}

	items, err := command.GetMenu(c, instanceID, scope, "")
	if err != nil {
		return err
	}
	status, err := command.MenuStatus(c, instanceID)
	if err != nil {
		return err
	}
	if err := command.DeleteMenu(c, instanceID, scope, ""); err != nil {
		return err
	}
	if err := command.SyncMenu(c, instanceID); err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("had %d items, ready=%v", len(items), status.Ready))
}
```

`clear_commands_on_disable` (default `true`) controls whether menus the framework wrote are cleared when switching from automatic to manual.

### List available commands

For help-style plugins, `command.List(c)` returns the commands in effect for the current session: `entry.Path` and `entry.Aliases` are names, and `entry.Description` is the command description in the current language. Group by `entry.PluginID`, display the localized `entry.PluginName` and `entry.PluginDescription`, and use `Name`, `Optional`, and `RawTail` from `entry.Params` to format usage. See the [official builtin plugin](https://github.com/AlonaBot/alonabot-plugin-builtin/blob/main/internal/builtin/handler/help.go) for a complete example.

The example below lists the todo plugin's command names and descriptions, using `strings.Join` to keep spaces between subcommand tokens:

```go
import (
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/command"
)

func listTodoCommands(c *sdk.CommandContext) error {
	entries, err := command.List(c)
	if err != nil {
		return err
	}
	var lines []string
	for _, entry := range entries {
		if entry.PluginID == "alonabot-plugin-todo" {
			lines = append(lines, strings.Join(entry.Path, " ")+" — "+entry.Description)
		}
	}
	return c.Reply(strings.Join(lines, "\n"))
}
```

Next: [Replying to messages](messages.md).
