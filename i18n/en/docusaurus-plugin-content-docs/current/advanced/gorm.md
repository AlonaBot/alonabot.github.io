---
title: Using GORM (sdk/gormdb)
description: Run GORM migrations, queries, and transactions on a plugin's managed SQLite database.
---

`sdk/gormdb` wraps the same managed SQLite connection as `sdk/sqlitedb`, inheriting Core's generation cloning, rollback on failed updates, and automatic shutdown. Slow queries and SQL errors are forwarded to the component's `slog` logger with bound parameter values redacted.

Pick either `sdk/sqlitedb` (see [Storage](../tutorial/storage.md)) or `sdk/gormdb` per plugin. When you do not need an ORM, `sdk/sqlitedb` uses less memory.

## Migration modes

| Entry point | Mode | When to use |
| --- | --- | --- |
| `gormdb.Migrations` | `versioned` | Recommended for production: runs strictly increasing `ID` steps in transactions with a ledger |
| `gormdb.Migrate` | `self` | Rapid prototyping or custom `AutoMigrate` workflows |

### Versioned migrations (`gormdb.Migrations`)

Register strictly increasing non-zero `ID` steps in `New()`. Never edit released steps; append a higher `ID` instead. Because managed SQLite uses a single connection, **always query through the callback's `tx`**:

```go title="plugin.go"
package plugin

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/gormdb"
	"gorm.io/gorm"
)

type Todo struct {
	ID    uint   `gorm:"primaryKey"`
	Owner string `gorm:"index;not null"`
	Body  string `gorm:"not null"`
}

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	gormdb.Migrations(p, []gormdb.Migration{
		{
			ID: 1,
			Up: func(ctx context.Context, tx *gorm.DB) error {
				return tx.WithContext(ctx).Migrator().CreateTable(&Todo{})
			},
		},
	})

	todo := p.Group("todo")
	todo.Command("add").Description("Add a to-do item").Handle(addTodo)
	todo.Command("list").Description("List to-do items").Handle(listTodos)
	return p
}
```

### Self-managed migrations (`gormdb.Migrate`)

To let GORM reconcile models with `AutoMigrate`, register `gormdb.Migrate` instead of `gormdb.Migrations`. The callback runs on every database preparation and must be idempotent:

```go
package plugin

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/gormdb"
	"gorm.io/gorm"
)

func registerAutoMigrate(p *sdk.Plugin) {
	gormdb.Migrate(p, func(ctx context.Context, db *gorm.DB) error {
		return db.WithContext(ctx).AutoMigrate(&Todo{}, &Note{})
	})
}
```

## Queries and transactions

Call `gormdb.Open(c)` in handlers to obtain `*gorm.DB` (do not close the underlying connection). Run atomic writes through `db.WithContext(c).Transaction` and use `tx` for every query inside the callback:

```go title="handlers.go"
package plugin

import (
	"fmt"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/gormdb"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type AddArgs struct {
	Text string `arg:"text,raw"`
}

type Note struct {
	Key   string `gorm:"primaryKey"`
	Value string
}

func addTodo(c *sdk.CommandContext, args AddArgs) error {
	db, err := gormdb.Open(c)
	if err != nil {
		return err
	}
	var full bool
	err = db.WithContext(c).Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&Todo{}).Where("owner = ?", c.User()).Count(&count).Error; err != nil {
			return err
		}
		if count >= c.Config().Int("limit") {
			full = true
			return nil
		}
		return tx.Create(&Todo{Owner: c.User(), Body: args.Text}).Error
	})
	if err != nil {
		return err
	}
	if full {
		return c.Reply("Your list is full.")
	}
	return c.Reply("Added: " + args.Text)
}

func listTodos(c *sdk.CommandContext) error {
	db, err := gormdb.Open(c)
	if err != nil {
		return err
	}
	var items []Todo
	if err := db.WithContext(c).Where("owner = ?", c.User()).Order("id").Find(&items).Error; err != nil {
		return err
	}
	if len(items) == 0 {
		return c.Reply("Nothing to do.")
	}
	lines := make([]string, len(items))
	for i, item := range items {
		lines[i] = fmt.Sprintf("%d. %s", i+1, item.Body)
	}
	return c.Reply(strings.Join(lines, "\n"))
}

func saveNote(c *sdk.CommandContext, key, value string) error {
	db, err := gormdb.Open(c)
	if err != nil {
		return err
	}
	return db.WithContext(c).Transaction(func(tx *gorm.DB) error {
		return tx.Clauses(clause.OnConflict{UpdateAll: true}).Create(&Note{
			Key:   key,
			Value: value,
		}).Error
	})
}
```
