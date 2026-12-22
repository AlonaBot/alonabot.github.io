---
title: 使用 GORM（sdk/gormdb）
description: 在插件受管 SQLite 数据库上使用 GORM 迁移、读写与事务。
---

`sdk/gormdb` 复用与 `sdk/sqlitedb` 完全相同的受管 SQLite 连接，享有相同的代次克隆与迁移失败回滚保护，插件停止时由框架统一关闭连接。慢查询与失败 SQL 自动输出到组件 `slog` 并隐藏绑定参数值。

一个插件只需在 `sdk/sqlitedb`（见[存储数据](../tutorial/storage.md)）和 `sdk/gormdb` 中二选一；不需要 ORM 时使用 `sdk/sqlitedb` 内存占用更少。

## 迁移方式

| 入口 | 迁移模式 | 适用场景 |
| --- | --- | --- |
| `gormdb.Migrations` | `versioned` | 生产推荐：按递增 `ID` 逐条事务提交并记录账本 |
| `gormdb.Migrate` | `self` | 快速原型或需要自行调用 `AutoMigrate` |

### 版本化迁移（`gormdb.Migrations`）

在 `New()` 中登记递增非零 `ID` 的迁移。已发布的迁移保持不变，新增结构追加新 `ID`。受管 SQLite 使用单连接，迁移回调 `Up` 内**必须始终使用传入的 `tx`**：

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

### 自管理迁移（`gormdb.Migrate`）

希望由 GORM 的 `AutoMigrate` 自动对齐表结构时，改用 `gormdb.Migrate`（与 `gormdb.Migrations` 二选一，每次准备数据库都会执行，须保证幂等）：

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

## 读写与事务

在 Handler 中调用 `gormdb.Open(c)` 获取 `*gorm.DB`（不要关闭底层连接），通过 `db.WithContext(c).Transaction` 执行原子读写，事务回调内始终使用 `tx`：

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
