---
title: 拆分大插件
description: 用子插件把代码按功能分到多个包里。
---

命令多了以后，全写在一个 `New` 里不好维护。子插件让你按功能把代码分到不同的包，每个包管自己的命令和配置。

## 注册子插件

在 `alonabot-plugin-todo/` 中按功能分包：

| 路径 | 用途 |
| --- | --- |
| `plugin.go` | 创建插件，注册子插件 |
| `internal/items/items.go` | 待办的增删查 |
| `internal/remind/remind.go` | 提醒 |

每个子包导出一个 `Register` 函数：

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

在 `New` 里把它们接上：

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

`p.Sub("items")` 返回一个子插件，上面能用的注册方法和 `p` 一样：`Command`、`Group`、`OnMessage`、`Every` 等。

## 共用数据库代码

一个插件只有一个受管数据库，迁移登记在 `sdk.NewPlugin()` 返回的插件上，不能登记在子插件上。把迁移和读写函数集中到 `internal/store`，各功能调用它的函数：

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

在 `New` 里注册子插件之前调用 `store.RegisterMigrations(p)`。`items` 的 `add` 改为调用 `store.AddItem(c, c.User(), args.Text)`。

`store` 只负责读写，“清单已满”之类的规则留在 `items`。提醒功能需要待办时，调用 `items` 导出的函数，规则就只有一份。

## 子插件的配置

子插件读取 `plugin_config_schema.json` 里和它同名的那一组配置：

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

`s.Config(c)` 读取当前调用中 `items` 子对象的快照，`s.Config()` 读取基础配置下的 `items`，`s.Config(presetID)` 读取指定组件方案下的 `items`。

## 给整个子插件设权限

```go
admin := p.Sub("admin").Permission(permission.Admin)
admin.OnButton(clear).Handle(clearItems)
admin.OnButton(help).Permission(permission.Anyone).Handle(showHelp)
```

缺省权限适用于子插件的命令、文本匹配、按钮及对应的延续。路由上的显式权限优先。示例中的清除按钮只允许管理员点击，帮助按钮允许所有人点击。
