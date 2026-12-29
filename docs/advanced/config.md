---
title: 配置 SDK 进阶
description: 结构体绑定、按会话覆盖、在代码中保存配置、动态选项、回复预览 DSL 与启动配置迁移。
---

本页说明在 Go 代码中读取、校验、覆盖、保存和迁移配置的进阶用法。全部 Schema 字段类型、默认值和属性见[配置项参考](../reference/config-schema.md)；运维侧创建和分配配置文件见[配置文件与策略](../usage/profiles.md)。

## 结构体绑定 {#bind}

`Config.Bind(dst any) error` 将当前配置视图的一次快照读入非空结构体指针，仅读取结构体中声明的字段。默认值、校验规则与密钥仍在 `plugin_config_schema.json` 中声明：

```go
package plugin

import (
	"encoding/json"
	"log/slog"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/config"
)

type Feed struct {
	Name string
	URL  string
}

type Settings struct {
	UserLimit uint16                     `config:"limits.per_user"`
	Length    [2]int64                   `config:"length"`
	Start     time.Time                  `config:"start"`
	RemindAt  time.Duration              `config:"remind_at"`
	Headers   map[string]json.RawMessage `config:"headers"`
	Feeds     []Feed                     `config:"feeds"`
	Storage   config.Template            `config:"storage"`
	Providers []config.Template          `config:"providers"`
	Local     string                     `config:"-"`
}

func readSettings(c *sdk.CommandContext) error {
	var cfg Settings
	if err := c.Config().Bind(&cfg); err != nil {
		return err
	}

	if cfg.Storage.Key() == "s3" {
		var s3 struct {
			Bucket    string
			SecretKey string
		}
		if err := cfg.Storage.Bind(&s3); err != nil {
			return err
		}
		slog.Info("s3 configured", "bucket", s3.Bucket)
	}
	return nil
}
```

字段路径优先使用 `config` 标签，其次取 `json` 标签首个逗号前的名称，否则将 Go 字段名转为蛇形命名（`UserID` → `user_id`、`BaseURL` → `base_url`）。未导出字段与标签为 `-` 的字段保持原值。

| Schema 类型 | Go 字段类型 |
| --- | --- |
| `string`、`text`、`bool` | `string`、`bool`（支持具名类型）；密钥沿用已授权值 |
| `int` | 能容纳该值的有符号或无符号整数（支持具名类型） |
| `float` | `float64`，或可无损表示的 `float32` |
| 范围滑块（`slider.range`） | `[2]T`，上下界分别按对应数值类型检查 |
| `date`、`datetime` | `time.Time`（空值对应零值） |
| `time` | 距午夜的 `time.Duration`（空值对应零值） |
| `object` | 嵌套结构体或只读 `config.Config` 子视图 |
| `list` | `[]string`、对象切片 `[]Feed` 或 `[]config.Config` |
| `dict` | `map[string]json.RawMessage` 或可无损解码的字符串键 Map（`any` 中数字为 `json.Number`） |
| `template`、`template_list` | `config.Template` 或 `[]config.Template`，先判断 `Key()` 再绑定内部字段 |

每次 `Bind` 读取同一修订快照；修改返回的切片、Map 或字节不会影响原配置。任一字段转换失败时，目标结构体完整保留调用前的值。

### 临时覆盖视图（`WithOverrides`）

`WithOverrides` 在不修改当前视图与活跃 Profile 的前提下返回叠加覆盖后的新视图。**覆盖键名始终从配置根开始写**，即使是在子对象视图上调用：

```go
package plugin

import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func previewLimit(c *sdk.CommandContext) (int64, error) {
	limits := c.Config().Object("limits")
	view, err := limits.WithOverrides(map[string]json.RawMessage{
		"limits.per_user": json.RawMessage("50"),
	})
	if err != nil {
		return 0, err
	}
	return view.Int("per_user"), nil
}
```

传入的键必须已在 Schema 中标记 `"profile": true`。

### 排查绑定错误 {#bind-errors}

`Bind` 读取已准备好的值，不会静默回填默认值来掩盖路径或类型错误：

- `undeclared field`：核对 Schema 与当前视图起点；在 `Object("limits")` 上写 `per_user`，不要重复写 `limits.per_user`。
- `integer overflows uint16`：核对符号与范围，或改用更宽整数类型；`float32` 丢失精度时改用 `float64`。
- `feeds.2.url`：表示列表中第三项的 `url` 不匹配；下标仅用于诊断，不能写进路径。
- 模板 `Key()` 为空表示未选择，先判断 `Key()` 再调用 `Bind`。排障日志中不要打印配置或密钥值。

## 可按会话覆盖的字段 {#可按会话覆盖的字段}

在允许按会话变化的非密钥字段上加 `"profile": true`：

```json title="plugin_config_schema.json"
{
  "limit": {
    "type": "int",
    "description": "Maximum items per user",
    "default": 20,
    "reload": "hot",
    "profile": true
  }
}
```

示例中的 `"reload": "hot"` 要求在插件启动前注册 `p.OnConfigChanged`，参见[热更新示例](../tutorial/config.md)。Handler 中的 `c.Config()` 自动返回当前会话生效的覆盖值。运维侧创建、编辑和分配 Profile 的 CLI 与 WebUI 步骤见[配置文件与策略](../usage/profiles.md)。

| 读取方式 | 使用位置 | 返回值 |
| --- | --- | --- |
| `c.Config()`、`p.Config(c)` | Handler 内 | 调用开始时的快照，包含当前组件方案的覆盖 |
| `p.Config()` | 启动回调、后台协程 | 组件基础配置 |
| `p.Config(presetID)` | 指定命名方案 | 按组件方案 ID 读取当前值，找不到时返回基础配置 |

- **适合标记**：处理消息时才读取的上限、开关、回复风格、模型选择。
- **不适合标记**：在 `OnStart` 中通过 `p.Config()` 读取的启动参数（数据库连接、后台周期），以及 `"secret": true` 密钥字段（框架禁止覆盖）。
- **单次调用稳定**：一次 Handler 调用内 `c.Config()` 保持不变；管理员修改配置后从下一条消息起生效。
- **按会话停用插件**：Profile 中停用某插件后，对应会话的命令、文本匹配与事件 Handler 均不会触发，定时任务与被调用的 RPC 服务照常运行，插件无需额外处理。

## 在代码中保存配置（`UpdateConfig`） {#update-config}

用 `UpdateConfig` 选择目标，链式调用 `Set` 或 `Reset`，最后执行一次 `Apply()` 并检查错误。下面的管理员命令修改当前会话为本组件选用的方案，所有共用该方案的 Profile 都会受到影响。

```go
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

type LimitArgs struct {
	Value int
}

func registerLimit(p *sdk.Plugin) {
	p.Command("todo-limit").Permission(permission.Admin).
		Handle(func(c *sdk.CommandContext, args LimitArgs) error {
			if err := p.UpdateConfig(c).Set("limit", args.Value).Apply(); err != nil {
				return err
			}
			return c.Reply("Limit updated")
		})
}
```

- `p.UpdateConfig(c)` 使用调用上下文中的组件方案并沿用取消信号和截止时间。未绑定命名方案时写入基础配置。
- `p.UpdateConfig(presetID)` 接受本组件已有的**方案 ID**。用 `p.UpdateConfig()`、`nil`、空字符串或 `"default"` 选择基础配置。
- 针对命名方案，Core 将 `"profile": true` 的字段写入该方案，其余字段写入基础配置。基础配置的改动须支持热更新。混合提交时先写基础配置，再写方案。
- `Set("limits.per_user", 0)` 写入零值。`Reset("limit")` 在命名方案中移除覆盖，在基础配置中恢复 Schema 默认值。
- **列表整表替换**：先绑定完整列表，修改后再保存。模板列表中的密钥用 `row.WithString("key", "")` 清除，再把返回的行放回列表。

| 返回值 | 含义 |
| --- | --- |
| `nil` | 已生效并保存 |
| `*config.SyncError`（用 `errors.As` 判断） | 至少部分改动已提交。重试前检查 `ChangedPaths` 中已保存的字段和 `Revision` 所示的基础配置修订号。仅写入方案时，基础修订号保持不变 |
| `errcode.InvalidArgument` | 字段未声明或值无效 |
| `errcode.FailedPrecondition` | 改动需要重启、管理员有尚未应用的修改，或配置刚被其他操作更新 |

基础配置热更新可能在 `Apply()` 返回前调用 `OnConfigLoad` 与 `OnConfigChanged`。调用前释放回调需要的锁，避免在回调内再次保存。当前 Handler 的 `c.Config()` 和 `p.Config(c)` 保持原快照。

## 动态选项 {#动态选项}

选项只能在运行时确定时，在 Schema 的 `string` 或字符串 `list` 字段上声明 `options_from`：

```json title="plugin_config_schema.json"
{
  "account": {
    "type": "string",
    "description": "Bot account",
    "options_from": { "source": "core.adapter_instances" }
  },
  "target_group": {
    "type": "string",
    "description": "Target group",
    "options_from": { "source": "core.chats", "filter": { "chat_type": "group" } }
  },
  "list": {
    "type": "string",
    "description": "To-do list",
    "options_from": { "source": "alonabot-plugin-todo/lists" }
  }
}
```

内置来源：

| `source` | 选项内容 | 支持的 `filter` |
| --- | --- | --- |
| `core.adapter_instances` | 已配置的机器人账号实例 | `adapter_id` |
| `core.chats` | 机器人见过的会话（保存完整 SID） | `adapter_id`、`chat_type`（`private`、`group`、`channel`） |

插件自定义来源通过 `p.ConfigOptions` 提供：

```go
package plugin

import (
	"context"
	"slices"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/options"
)

func registerListOptions(p *sdk.Plugin) {
	p.ConfigOptions("lists", func(ctx context.Context, q options.Query) (options.Page, error) {
		choices := []options.Option{
			{Value: "personal", Label: "Personal"},
			{Value: "work", Label: "Work"},
		}
		var page options.Page
		for _, opt := range choices {
			if len(q.Values) > 0 && !slices.Contains(q.Values, opt.Value) {
				continue
			}
			if len(q.Values) == 0 && !strings.Contains(strings.ToLower(opt.Label), strings.ToLower(q.Search)) {
				continue
			}
			if q.Limit > 0 && len(page.Options) == q.Limit {
				page.More = true
				break
			}
			page.Options = append(page.Options, opt)
		}
		return page, nil
	})
}
```

`q.Values` 非空时按已保存值返回显示标签；搜索时结合 `q.Search` 与 `q.Limit` 分页并在仍有后续项时设置 `page.More = true`。

## 回复预览 {#回复预览}

在 Schema 字段中声明 `example`，让管理员在表单中实时预览不同配置下的回复效果（仅静态展示，不会运行插件）：

```json title="plugin_config_schema.json"
{
  "greeting": {
    "type": "string",
    "default": "Hello",
    "example": {
      "input": "hello",
      "reply": [
        { "text": "{greeting}, Alice!" },
        { "image": "examples/greeting.png", "alt": "Greeting card" }
      ]
    }
  },
  "mode": {
    "type": "string",
    "options": ["simple", "detailed"],
    "default": "simple",
    "example": [
      {
        "condition": { "mode": "simple" },
        "input": "status",
        "reply": "OK"
      },
      {
        "condition": { "mode": "detailed" },
        "input": "status",
        "reply": "OK — 3 tasks pending"
      }
    ]
  }
}
```

- `input` 不写命令前缀；`reply` 可为字符串或文本/图片片段数组。
- 预览图片放在工程 `examples/` 目录，支持 PNG、JPEG、WebP 与 GIF 且扩展名须与内容一致；`alonabot check`、`build`、`pack` 会校验引用，`pack` 只打包被引用的图片。
- 占位符支持 `{field}`、嵌套对象 `{group.field}`、模板选中键 `{mode.$key}` 与模板字段 `{mode.<模板键>.<字段>}`（未选中时为空）；带 `labels` 的选项显示当前语言标签；字面花括号写成 `{{` 与 `}}`。密钥、`list`、`dict`、`object` 和 `template_list` 不可引用。
- 多示例数组可结合 `condition`（如 `{"mode.$key": "simple", "enabled": true}`）按条件展示。

示例翻译写在 `i18n/<语言>.json` 的 `config.<字段>.example` 下，结构与原示例一致，按位置覆盖 `input`、`reply` 和片段的 `text`、`alt`；数组跳过中间某项时填 `{}`：

```json title="i18n/zh-CN.json"
{
  "config": {
    "greeting": {
      "example": {
        "reply": [
          { "text": "{greeting}，Alice！" },
          { "alt": "问候卡片" }
        ]
      }
    },
    "mode": {
      "example": [
        {},
        { "reply": "正常 — 3 条待办" }
      ]
    }
  }
}
```

## 配置迁移（`OnConfigLoad`） {#配置迁移}

重命名或移除配置项时，旧键值会保留在用户配置中且不影响启动。若需将旧键迁移到新键，登记 `p.OnConfigLoad`：

```go
package plugin

import (
	"context"
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func registerConfigMigration(p *sdk.Plugin) {
	p.OnConfigLoad(func(ctx context.Context, raw json.RawMessage) (json.RawMessage, error) {
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err != nil {
			return nil, err
		}
		if old, ok := fields["max"]; ok {
			if _, exists := fields["limit"]; !exists {
				fields["limit"] = old
			}
			delete(fields, "max")
		}
		return json.Marshal(fields)
	})
}
```

每次加载配置都会执行该回调，实现须保持幂等，并且只处理配置 JSON，不要访问数据库或网络。
