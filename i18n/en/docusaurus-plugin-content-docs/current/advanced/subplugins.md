---
title: Split large plugins
description: Organize features into packages with subplugins.
---

As command counts grow, subplugins let each package manage its own commands and configuration.

## Register subplugins

Split `alonabot-plugin-todo/` by feature:

| Path | Purpose |
| --- | --- |
| `plugin.go` | Create the plugin and register subplugins |
| `internal/items/items.go` | Add, remove, and query todos |
| `internal/remind/remind.go` | Reminders |

Each package exports a `Register` function:

```go title="internal/items/items.go"
package items

import "github.com/AlonaBot/AlonaBot/sdk"

func Register(s *sdk.SubPlugin) {
	todo := s.Group("todo")
	todo.Command("add").Handle(add)
	todo.Command("list").Handle(list)
}

type AddArgs struct {
	Text string `arg:"text,raw"`
}

func add(c *sdk.CommandContext, args AddArgs) error { return c.Reply("Added: " + args.Text) }
func list(c *sdk.CommandContext) error             { return c.Reply("Nothing to do.") }
```

Connect them in `New`:

```go title="plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-todo/internal/items"
	"example.com/alonabot-plugin-todo/internal/remind"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	items.Register(p.Sub("items"))
	remind.Register(p.Sub("remind"))
	return p
}
```

`p.Sub("items")` returns a subplugin with the same registration methods as `p`, including `Command`, `Group`, `OnMessage`, and `Every`.

## Share database code

A plugin has one managed database. Register migrations on the plugin returned by `sdk.NewPlugin()`, since subplugins cannot register them. Keep migrations and queries in `internal/store` and call its functions from each feature:

```go title="internal/store/items.go"
package store

import (
	"context"
	"database/sql"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/sqlitedb"
)

func RegisterMigrations(p *sdk.Plugin) {
	sqlitedb.Migrations(p, []sqlitedb.Migration{{
		ID: 1,
		Up: func(ctx context.Context, tx *sql.Tx) error {
			_, err := tx.ExecContext(ctx, `CREATE TABLE todos (
				id    INTEGER PRIMARY KEY,
				owner TEXT NOT NULL,
				body  TEXT NOT NULL
			)`)
			return err
		},
	}})
}

func AddItem(ctx context.Context, owner, body string) error {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "INSERT INTO todos (owner, body) VALUES (?, ?)", owner, body)
	return err
}
```

Call `store.RegisterMigrations(p)` in `New` before registering subplugins, and change `add` in `items` to call `store.AddItem(c, c.User(), args.Text)`.

`store` only reads and writes data. Rules such as a full list stay in `items`. When reminders need todos, call a function exported by `items` so each rule exists once.

## Subplugin configuration

A subplugin reads the group with the same name in `plugin_config_schema.json`:

```json title="plugin_config_schema.json"
{
  "items": {
    "type": "object",
    "items": {
      "limit": { "type": "int", "default": 20 }
    }
  },
  "remind": {
    "type": "object",
    "items": {
      "max_minutes": { "type": "int", "default": 1440 }
    }
  }
}
```

```go title="internal/items/items.go"
func Register(s *sdk.SubPlugin) {
	s.Command("limit").Handle(func(c *sdk.CommandContext) error {
		return c.Reply(fmt.Sprint(s.Config(c).Int("limit")))
	})
}
```

`s.Config(c)` reads the invocation snapshot under `items`. Use `s.Config()` for base values or `s.Config(presetID)` for the selected component preset, both scoped to `items`.

## Subplugin permissions

```go
admin := p.Sub("admin").Permission(permission.Admin)
admin.OnButton(clear).Handle(clearItems)
admin.OnButton(help).Permission(permission.Anyone).Handle(showHelp)
```

The default applies to the subplugin's commands, text matchers, buttons, and their continuations. Explicit route permissions take precedence. The clear button requires an administrator. Anyone can click the help button.
