---
title: 配置项参考
description: plugin_config_schema.json 里可以写的全部类型和属性。
---

`plugin_config_schema.json` 是一个 JSON 对象，每个键是一个配置项。键的顺序就是表单里显示的顺序。Adapter 的 `adapter_config_schema.json` 格式相同。

```json
{
  "greeting": {
    "type": "string",
    "description": "Greeting",
    "hint": "Shown when a user says hello",
    "default": "Hello"
  }
}
```

键只能用字母、数字、`_`、`-`。

## 类型

| `type` | 值 | 表单 | 读取 |
| --- | --- | --- | --- |
| `string` | 文字 | 单行输入；有 `options` 时是下拉框 | `String(key)` |
| `text` | 文字 | 多行输入 | `String(key)` |
| `int` | 整数 | 数字输入 | `Int(key)`，返回 `int64` |
| `float` | 浮点数 | 数字输入 | `Float(key)`，返回 `float64` |
| `int` 开启 `slider.range` | `[下界, 上界]` | 双端滑块 | `IntRange(key)`，返回两个 `int64` |
| `float` 开启 `slider.range` | `[下界, 上界]` | 双端滑块 | `FloatRange(key)`，返回两个 `float64` |
| `date` | `YYYY-MM-DD` | 日期选择器 | `Date(key)`，返回当天 UTC 零点的 `time.Time` |
| `time` | `HH:MM`（24 小时制，精确到分钟） | 时间选择器 | `TimeOfDay(key)`，返回距零点的 `time.Duration` |
| `datetime` | 带 UTC 偏移的 RFC 3339 字符串，精确到秒 | 日期时间选择器 | `DateTime(key)`，返回保留偏移的 `time.Time` |
| `bool` | 布尔值 | 开关 | `Bool(key)` |
| `list` | 一组文字 | 可增删的行；有 `options` 时是多选 | `Strings(key)` |
| `list` 带 `items` | 一组对象 | 可增删的行，每行是一组子项 | `Objects(key)` |
| `object` | 一组子配置项 | 分组 | `Object(key)` |
| `dict` | 任意键值 | 键值对编辑 | `Dict(key)` |
| `template` | 多选一，每个选项有自己的子项 | 选择后显示对应的子项 | `Template(key)` |
| `template_list` | 一组 `template` | 可增删的行 | `TemplateList(key)` |

WebUI 按浏览器时区显示和选择 `datetime`，保存时写入对应的偏移。例如，`2026-12-15T09:00:00+08:00` 在 UTC 时区显示为当天 `01:00:00`。目前无法设置日期上下限。

## 结构体绑定 {#bind}

`Config.Bind(dst any) error` 只读结构体里声明的字段。传入非空的具名或匿名结构体指针。默认值、校验规则和密钥仍在 Schema 里声明。

把下文的[分组](#分组)和[一组对象](#一组对象)合在一份配置里，可以这样读：

```go
type Feed struct {
    Name string
    URL  string
}
var settings struct {
    UserLimit uint16 `config:"limits.per_user"`
    Limits struct {
        PerChat int
    }
    Feeds []Feed
    Local string `config:"-"`
}
if err := c.Config().Bind(&settings); err != nil {
    return err
}
```

字段路径优先用 `config` 标签，其次用 `json` 标签第一个逗号前的名称，最后把 Go 字段名转成蛇形命名（`UserID` → `user_id`，`BaseURL` → `base_url`）。大小写和连字符用 `config:"API-Key"` 原样指定；相邻缩写可写 `json:"api_url,omitempty"`。未导出字段和选中标签名为 `-` 的字段保留原值。

路径从当前对象出发，只能穿过对象。列表下标、字典键和模板选择由 Go 代码处理。即使在子视图调用 `WithOverrides`，覆盖路径也要从根开始写。

| Schema | Go 字段 |
| --- | --- |
| `string`、`text`、`bool` | 对应 `string` 或 `bool`，可用具名类型；密钥沿用访问器能读取的已授权值 |
| `int` | 能容纳该值的有符号或无符号整数，含具名类型 |
| `float` | `float64`，或能精确表示该值的 `float32` |
| 数值范围 | `[2]T`，上下界分别按对应数值类型检查 |
| `date`、`datetime`、`time` | 日期和时间戳用 `time.Time`，当天时刻用从午夜起算的 `time.Duration`；空值为对应 Go 零值 |
| `object` | 嵌套结构体或只读的 `config.Config` 子视图 |
| `list` | 字符串列表用 `[]string`；对象列表用 `[]Feed` 或 `[]config.Config` |
| `dict` | `map[string]json.RawMessage` 或值能逐项无损解码的字符串键 Map；`any` 中的数字用 `json.Number` |
| `template`、`template_list` | `config.Template` 或 `[]config.Template`，先用 `Key()` 判断选择，再绑定内部字段 |

每次绑定读取一份快照。修改返回的切片、Map 和原始字节不会影响快照。即使最后一个列表元素转换失败，整个目标结构体也会保留原值。

## 属性

| 属性 | 用于 | 含义 |
| --- | --- | --- |
| `type` | 全部 | 必填 |
| `description` | 全部 | 表单里的标题。不写时显示键名 |
| `hint` | 全部 | 标题下面的说明文字 |
| `obvious_hint` | 全部 | 为 `true` 时醒目地显示 `hint` |
| `default` | 除 `object` 外 | 没有设置时的值 |
| `required` | `string`、`text`、`date`、`time`、`datetime`、`list`、`dict`、`template`、`template_list` | 为 `true` 时不能为空 |
| `secret` | `string`、`text` | 为 `true` 时是密钥，不能同时写 `default` 或 `options` |
| `options` | `string`、不带 `items` 的 `list` | 可选的值 |
| `labels` | 同上 | 各选项显示的文字，和 `options` 按顺序对应 |
| `options_from` | 同上 | 选项来自运行时，见[动态选项](#动态选项) |
| `slider` | `int`、`float` | `{"min": 0, "max": 100, "step": 5}`，显示成滑块，并限制取值范围 |
| `slider.range` | `int`、`float` | 设为 `true` 时，用双端滑块选择区间，见[范围滑块与日期时间](#范围滑块与日期时间) |
| `editor_mode` | `string`、`text` | 为 `true` 时用代码编辑器输入 |
| `editor_language` | `string`、`text` | 代码编辑器的语言，缺省 `json` |
| `condition` | 全部 | `{"另一项的键": 值}`，另一项等于这个值时才显示。只影响显示 |
| `invisible` | 全部 | 为 `true` 时不在表单里显示 |
| `items` | `object`、`list` | 子配置项 |
| `templates` | `template`、`template_list` | 各个模板 |
| `reload` | 全部 | `"hot"` 或 `"restart"`（缺省），见[热更新配置](../tutorial/config.md#热更新配置) |
| `profile` | 非密钥项 | 为 `true` 时可以[按会话设置不同的值](../advanced/profiles.md) |
| `example` | 全部 | 在表单里预览「这样设置机器人会怎么回复」，见[回复预览](#回复预览) |

## 默认值

每个配置项都一定有值。没设置时用 `default`；没写 `default` 时：

| 类型 | 值 |
| --- | --- |
| `string`、`text` | `""` |
| 单值 `int`、`float` | `0` |
| 开启 `slider.range` 的 `int`、`float` | `[min, max]` |
| `date`、`time`、`datetime` | `""`，SDK 返回对应 Go 类型的零值 |
| `bool` | `false` |
| `list`、`template_list` | 空 |
| `dict` | 空 |
| `template` | 没有选择，`Key()` 返回 `""` |

## 例子

### 范围滑块与日期时间

```json
{
  "length": {
    "type": "int",
    "slider": { "min": 0, "max": 200, "step": 10, "range": true },
    "default": [20, 80]
  },
  "ratio": {
    "type": "float",
    "slider": { "min": 0, "max": 1, "step": 0.1, "range": true },
    "default": [0.1, 0.3]
  },
  "start": { "type": "date", "default": "2026-12-01" },
  "remind_at": { "type": "time", "default": "08:30" },
  "deadline": { "type": "datetime", "default": "2026-12-15T09:00:00+08:00" }
}
```

区间须满足 `min ≤ 下界 ≤ 上界 ≤ max`，上下界可以相等。声明中的区间或日期时间默认值无效时，schema 校验失败。加载配置时，若上下界逆序或任一端越界，整个区间恢复默认值，框架不会对调两端。日期时间格式错误时也恢复默认值。

将 `c.Config()` 的返回值传给下面的函数。混用单值和区间读取方法（如 `Int` 和 `IntRange`）会触发 `panic`，错误信息包含字段路径。

```go
package reminder

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk/config"
)

func printSettings(values config.Config) {
	minLength, maxLength := values.IntRange("length")
	minRatio, maxRatio := values.FloatRange("ratio")
	start := values.Date("start")
	remindAt := values.TimeOfDay("remind_at")
	deadline := values.DateTime("deadline")
	fmt.Println(minLength, maxLength, minRatio, maxRatio)
	fmt.Println(start, remindAt, deadline)
}
```

### 下拉选项

```json
{
  "style": {
    "type": "string",
    "description": "Reply style",
    "options": ["short", "detailed"],
    "labels": ["Short", "Detailed"],
    "default": "short"
  }
}
```

```go
detailed := c.Config().String("style") == "detailed"
```

存下来的是 `options` 里的值，`labels` 只用于显示。

### 分组

```json
{
  "limits": {
    "type": "object",
    "description": "Limits",
    "items": {
      "per_user": { "type": "int", "default": 20 },
      "per_chat": { "type": "int", "default": 100 }
    }
  }
}
```

```go
limits := c.Config().Object("limits")
perUser := limits.Int("per_user")
```

### 一组对象

```json
{
  "feeds": {
    "type": "list",
    "description": "Feeds",
    "items": {
      "name": { "type": "string" },
      "url":  { "type": "string", "required": true }
    }
  }
}
```

```go
for _, feed := range c.Config().Objects("feeds") {
    c.Logger().Info("configured feed", "url", feed.String("url"))
}
```

### 多选一

不同的选项需要填不同的内容时用 `template`：

```json
{
  "storage": {
    "type": "template",
    "description": "Storage",
    "templates": {
      "local": {
        "name": "Local disk",
        "items": { "path": { "type": "string", "default": "./files" } }
      },
      "s3": {
        "name": "S3",
        "items": {
          "bucket": { "type": "string", "required": true },
          "secret_key": { "type": "string", "secret": true }
        }
      }
    }
  }
}
```

```go
storage := c.Config().Template("storage")
switch storage.Key() {
case "local":
    c.Logger().Info("local storage", "path", storage.String("path"))
case "s3":
    var account struct{ Bucket, SecretKey string }
    if err := storage.Bind(&account); err != nil {
        return err
    }
    c.Logger().Info("S3 storage", "bucket", account.Bucket)
}
```

未选择模板时，`Key()` 为空，绑定内部字段会返回错误。若声明的是 `template_list`，遍历 `c.Config().TemplateList("providers")`，对每一项分别判断 `Key()`；同一列表里的选择可以不同。

### 条件显示

```json
{
  "notify": { "type": "bool", "default": false },
  "notify_session": {
    "type": "string",
    "description": "Where to send notifications",
    "condition": { "notify": true }
  }
}
```

`notify` 打开时才显示 `notify_session`。

## 动态选项

选项在运行时才知道（比如「选一个机器人账号」）时用 `options_from`：

```json
{
  "account": {
    "type": "string",
    "description": "Bot account",
    "options_from": { "source": "core.adapter_instances" }
  }
}
```

内置的来源：

| `source` | 选项 | `filter` |
| --- | --- | --- |
| `core.adapter_instances` | 已配置的机器人账号 | `adapter_id` |
| `core.chats` | 机器人见过的会话 | `adapter_id`、`chat_type`（`private`、`group`、`channel`） |

```json
{ "options_from": { "source": "core.chats", "filter": { "chat_type": "group" } } }
```

选项也可以由插件自己提供：

```json
{ "options_from": { "source": "alonabot-plugin-todo/lists" } }
```

```go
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
        if len(page.Options) == q.Limit {
            page.More = true
            break
        }
        page.Options = append(page.Options, opt)
    }
    return page, nil
})
```

返回 `options.Page{Options: ..., More: ...}`，每个 `options.Option` 用 `Value` 保存值、`Label` 提供显示名。`core.chats` 的保存值是完整会话 SID。`q.Values` 非空时，按保存值返回显示名；搜索时使用 `q.Search`，按 `q.Limit` 分页。

## 回复预览

`example` 让机器人主人在填表单时看到效果：

```json
{
  "greeting": {
    "type": "string",
    "default": "Hello",
    "example": { "input": "hello", "reply": "{greeting}, Alice!" }
  }
}
```

表单里这一项下面会显示一段对话：用户发 `/hello`，机器人回 `Hello, Alice!`。机器人主人修改输入框的内容时，预览跟着变。

- `input` 是用户发的内容，不写命令前缀。
- `reply` 是机器人的回复。`{键}` 会换成表单里当前的值。
- 回复里要带图片时，`reply` 写成数组，图片放在工程的 `examples/` 目录下：

```json
"reply": [
  { "text": "{greeting}" },
  { "image": "examples/greeting.png", "alt": "A greeting card" }
]
```

图片支持 PNG、JPEG、WebP 和 GIF，扩展名要和内容一致；`alonabot check`、`build`、`pack` 会检查引用，`pack` 只打包被引用的图片。

- 对象里的字段写成 `{group.greeting}`；带 `labels` 的选项显示当前语言的标签。
- 模板用 `{mode.$key}` 取选中的模板，用 `{mode.<模板键>.<字段>}` 取该模板的字段；没选中的模板显示为空。
- 密钥、`list`、`dict`、`object` 和 `template_list` 不能被引用。字面的花括号写成 `{{`、`}}`。
- 一个字段可以有多个示例，`example` 写成数组。加上 `condition` 只在条件成立时显示，例如 `"condition": {"mode.$key": "simple", "enabled": true}`。

示例的翻译写在 `i18n/<语言>.json` 的 `config.<字段>.example` 下，形状和原示例一致，按位置覆盖 `input`、`reply` 和片段的 `text`、`alt`；没写的沿用原文，跳过数组中间一项时填 `{}`。

预览只是展示，不会真的运行插件。

## 翻译

`description`、`hint`、`labels` 用英文写，其他语言放在 `i18n/<语言>.json` 的 `config` 下：

```json title="i18n/zh-CN.json"
{
  "config": {
    "style": {
      "description": "回复风格",
      "labels": ["简短", "详细"]
    },
    "limits": {
      "description": "上限",
      "items": {
        "per_user": { "description": "每人" }
      }
    }
  }
}
```

## 值不合法时

配置加载时，框架按 Schema 转换和校验输入值：

- 类型不对但能转换（比如数字写成了字符串 `"20"`）：自动转换。
- 转换不了，或者不在 `options` 里、超出 `slider` 范围：用默认值。
- 修正后 `required` 的项仍然为空：插件启动失败，错误信息里指出是哪一项。

每次修正都会记在日志里，并在管理界面上提示。

### 排查绑定错误 {#bind-errors}

绑定读取的是已经准备好的值，不会再补默认值来掩盖路径或类型错误。

- `undeclared field`：核对 Schema 和当前视图。在 `Object("limits")` 上写 `per_user`，不要再写 `limits.per_user`。
- `integer overflows uint16`：核对符号和范围，或改用更宽的类型。`float32` 会丢精度时改用 `float64`。
- `feeds.2.url` 指第三项的 `url`，检查该项和 Go 字段类型。下标只出现在诊断里，不能写进读取路径。
- 模板键为空表示未选择。先判断键，再绑定内部字段。不要在排障日志里打印配置或密钥值。

## 改名和删除配置项

删掉或改名的配置项，旧的值会留在用户的配置里，不影响运行。想把旧值搬到新的键上，用 `OnConfigLoad`：

```go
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
```

它在每次加载配置时执行，所以要写成执行多次结果也一样。里面只处理配置，不要访问数据库或网络。
