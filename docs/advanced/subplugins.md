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
| `items/items.go` | 待办的增删查 |
| `remind/remind.go` | 提醒 |

每个子包导出一个 `Register` 函数：

```go title="items/items.go"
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
	"example.com/alonabot-plugin-todo/items"
	"example.com/alonabot-plugin-todo/remind"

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

```go title="items/items.go"
func Register(s *sdk.SubPlugin) {
	s.Command("limit").Handle(func(c *sdk.CommandContext) error {
		return c.Reply(fmt.Sprint(s.Config().Int("limit")))
	})
}
```

`s.Config()` 只能看到 `items` 下面的配置，看不到 `remind` 的。

## 给整个子插件设权限

```go
admin := p.Sub("admin").Permission(permission.Admin)
admin.OnButton(clear).Handle(clearItems)
admin.OnButton(help).Permission(permission.Anyone).Handle(showHelp)
```

缺省权限适用于子插件的命令、文本匹配、Raw、按钮及对应的延续。路由上的显式权限优先。示例中的清除按钮只允许管理员点击，帮助按钮允许所有人点击。
