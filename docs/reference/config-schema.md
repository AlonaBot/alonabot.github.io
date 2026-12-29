---
title: 配置项参考
description: plugin_config_schema.json 与 adapter_config_schema.json 的全部字段类型、属性与声明示例。
---

`plugin_config_schema.json` 是一个 JSON 对象，每个键声明一项配置，键的顺序即表单显示顺序。Adapter 的 `adapter_config_schema.json` 格式相同。键只能包含字母、数字、`_`、`-`。

```json title="plugin_config_schema.json"
{
  "greeting": {
    "type": "string",
    "description": "Greeting",
    "hint": "Shown when a user says hello",
    "default": "Hello"
  }
}
```

在 Go 中读取配置（结构体绑定 `Config.Bind`、动态选项回调 `p.ConfigOptions`、配置迁移 `p.OnConfigLoad`、Profile 覆盖与回复预览 DSL）见[高级配置与 Profile 覆盖](../advanced/config.md)。

## 类型

| `type` | 值 | 表单控件 | Go 访问器 |
| --- | --- | --- | --- |
| `string` | 字符串 | 单行输入；带 `options` 时为下拉框 | `String(key)` |
| `text` | 字符串 | 多行输入 | `String(key)` |
| `int` | 整数 | 数字输入 | `Int(key)`（`int64`） |
| `float` | 浮点数 | 数字输入 | `Float(key)`（`float64`） |
| `int` 开启 `slider.range` | `[下界, 上界]` | 双端滑块 | `IntRange(key)` |
| `float` 开启 `slider.range` | `[下界, 上界]` | 双端滑块 | `FloatRange(key)` |
| `date` | `YYYY-MM-DD` | 日期选择器 | `Date(key)`（UTC 零点 `time.Time`） |
| `time` | `HH:MM`（24 小时制） | 时间选择器 | `TimeOfDay(key)`（`time.Duration`） |
| `datetime` | 带 UTC 偏移的 RFC 3339（精确到秒） | 日期时间选择器 | `DateTime(key)`（保留偏移 `time.Time`） |
| `bool` | 布尔值 | 开关 | `Bool(key)` |
| `list` | 字符串数组 | 可增删列表；带 `options` 时为多选 | `Strings(key)` |
| `list` 带 `items` | 对象数组 | 可增删对象行 | `Objects(key)` |
| `object` | 子字段对象 | 分组 | `Object(key)` |
| `dict` | 任意键值对对象 | 键值对编辑器 | `Dict(key)` |
| `template` | 单选模板及其子字段 | 切换模板并显示对应子字段 | `Template(key)` |
| `template_list` | 模板对象数组 | 可增删模板行 | `TemplateList(key)` |

WebUI 按浏览器时区显示并选择 `datetime`，保存时写入对应偏移（如 `2026-12-15T09:00:00+08:00`）。

## 属性

| 属性 | 适用类型 | 含义 |
| --- | --- | --- |
| `type` | 全部 | 必填，字段类型 |
| `description` | 全部 | 表单标题；缺省显示键名 |
| `hint` | 全部 | 标题下方的说明文字 |
| `obvious_hint` | 全部 | 为 `true` 时醒目高亮显示 `hint` |
| `default` | 除 `object` 外 | 未设置时的默认值 |
| `required` | `string`、`text`、`date`、`time`、`datetime`、`list`、`dict`、`template`、`template_list` | 为 `true` 时不能为空 |
| `secret` | `string`、`text` | 为 `true` 时标记为密钥，不能与 `default`、`options`、`options_from` 或 `profile` 同时使用 |
| `options` | `string`、不带 `items` 的 `list` | 允许的取值列表 |
| `labels` | 同上 | 各选项的显示标签，按顺序对应 `options` |
| `options_from` | 同上 | 运行时动态选项来源（`{"source": "...", "filter": {...}}`） |
| `slider` | `int`、`float` | `{"min": 0, "max": 100, "step": 5}`，可选 `"range": true` 开启双端滑块 |
| `editor_mode` | `string`、`text` | 为 `true` 时使用代码编辑器输入 |
| `editor_language` | `string`、`text` | 代码编辑器高亮语言，缺省 `json` |
| `condition` | 全部 | `{"同级键": 预期值}`，满足时才显示并检查 `required`，见[条件显示](#条件显示) |
| `invisible` | 全部 | 为 `true` 时在表单中隐藏该字段（仍参与 Schema 校验与数据加载） |
| `items` | `object`、`list` | 子配置项声明对象 |
| `templates` | `template`、`template_list` | 可选模板声明（每个模板含 `name`、`items`，可选 `hint`、`display_item`、`hide_hint_in_list`） |
| `reload` | 全部 | `"hot"` 或 `"restart"`（缺省），见[热更新配置](../tutorial/config.md#热更新配置) |
| `profile` | 非密钥项 | `true` 允许在组件的[配置方案](../usage/profiles.md#presets)中覆盖此字段，供一个或多个 Profile 使用 |
| `example` | 全部 | 表单实时回复预览声明，语法详见[高级配置](../advanced/config.md) |

## 默认值

字段未显式配置时使用 `default`；未声明 `default` 时按类型补齐：

| 类型 | 隐式默认值 |
| --- | --- |
| `string`、`text` | `""` |
| 单值 `int`、`float` | `0` |
| 范围 `int`、`float`（`slider.range: true`） | `[min, max]` |
| `date`、`time`、`datetime` | `""`（Go 零值） |
| `bool` | `false` |
| `list`、`template_list` | `[]` |
| `dict` | `{}` |
| `template` | 未选择（`Key()` 为 `""`） |

## 声明示例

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

范围须满足 `min ≤ 下界 ≤ 上界 ≤ max`；加载时若逆序或越界，整个区间恢复默认值（不会对调两端）。

### 下拉单选与列表多选

```json
{
  "style": {
    "type": "string",
    "description": "Reply style",
    "options": ["short", "detailed"],
    "labels": ["Short", "Detailed"],
    "default": "short"
  },
  "triggers": {
    "type": "list",
    "description": "Conversation triggers",
    "options": ["private", "mention", "wake_word"],
    "labels": ["Private chat", "Group mention or reply", "Wake word"],
    "default": ["private", "mention"]
  }
}
```

配置中保存 `options` 的值，`labels` 仅用于界面显示。

### 分组、对象列表与任意键值字典

```json
{
  "limits": {
    "type": "object",
    "description": "Limits",
    "items": {
      "per_user": { "type": "int", "default": 20 },
      "per_chat": { "type": "int", "default": 100 }
    }
  },
  "feeds": {
    "type": "list",
    "description": "Feeds",
    "items": {
      "name": { "type": "string" },
      "url": { "type": "string", "required": true }
    }
  },
  "headers": {
    "type": "dict",
    "description": "Extra request metadata",
    "default": { "X-Client": "alonabot" }
  }
}
```

### 单选模板与模板列表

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
  },
  "notifiers": {
    "type": "template_list",
    "description": "Notification channels",
    "templates": {
      "webhook": {
        "name": "Webhook",
        "display_item": "name",
        "items": {
          "name": { "type": "string", "required": true },
          "url": { "type": "string", "required": true }
        }
      },
      "email": {
        "name": "Email",
        "display_item": "address",
        "items": {
          "address": { "type": "string", "required": true }
        }
      }
    }
  }
}
```

`display_item` 指定列表中每一项折叠展示时使用的子字段路径（须指向 `string` 字段）。模板的 `hint` 显示在模板名称下方，设 `"hide_hint_in_list": true` 可不在列表中显示。

### 条件显示

用 `condition` 让字段只在同级的其他字段取特定值时显示。下面的连接配置中，`url` 只在正向模式显示，`cert` 只在反向模式且开启 `tls` 时显示：

```json title="plugin_config_schema.json"
{
  "mode": {
    "type": "string",
    "options": ["forward", "reverse"],
    "default": "forward"
  },
  "tls": {
    "type": "bool",
    "condition": { "mode": "reverse" }
  },
  "url": {
    "type": "string",
    "required": true,
    "condition": { "mode": "forward" }
  },
  "cert": {
    "type": "string",
    "required": true,
    "condition": { "mode": "reverse", "tls": true }
  }
}
```

- **只能引用同级字段**，即写在同一个 `{}` 里的字段。`items` 或模板里的字段不能引用外层字段。
- **值完全相等才算满足**，类型要与被引用的字段一致。未填写的字段按默认值比较。
- **写多个键时须全部满足**。不支持「任一满足」、不等于或大小比较。几套互斥的字段可改用 [`template`](#单选模板与模板列表)。
- **只比较值，不看被引用的字段是否显示**。上例的 `cert` 因此同时写了 `mode` 和 `tls`，否则切回正向模式后，之前开启的 `tls` 仍会让它显示。

条件不满足时：

| 项目 | 行为 |
| --- | --- |
| 表单 | 不显示该字段 |
| 已保存的值 | 保留，条件再次满足时恢复显示 |
| `required` | 不检查 |
| 类型和 `options` | 照常检查 |
| Go 代码 | 仍能读到该字段的值，使用前先判断 `mode` 等控制字段 |

引用了不存在的同级字段，或预期值类型不符，`alonabot check` 会报错。

### 代码编辑器、醒目提示与隐藏字段

```json
{
  "notify_session": {
    "type": "string",
    "description": "Notification target",
    "hint": "Paste a full conversation SID such as main:group:-100123456.",
    "obvious_hint": true
  },
  "extra_body": {
    "type": "text",
    "description": "Extra JSON payload",
    "editor_mode": true,
    "editor_language": "json",
    "default": "{}"
  },
  "legacy_flag": {
    "type": "bool",
    "invisible": true,
    "default": false
  }
}
```

### 动态选项来源

```json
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
  "todo_list": {
    "type": "string",
    "description": "Default list",
    "options_from": { "source": "alonabot-plugin-todo/lists" }
  }
}
```

| 内置 `source` | 选项值 | 支持的 `filter` |
| --- | --- | --- |
| `core.adapter_instances` | 已配置的 Adapter 实例名 | `adapter_id` |
| `core.chats` | 已知聊天会话的完整 SID | `adapter_id`、`chat_type`（`private`、`group`、`channel`） |

插件自定义选项来源的 Go 实现（`p.ConfigOptions`）见[高级配置](../advanced/config.md)。

## 翻译

`description`、`hint`、`labels` 建议在 Schema 中用英文编写，其他语言放在 `i18n/<语言>.json` 的 `config` 键下：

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

## 值校验与自动校正

加载配置时，框架按 Schema 转换并校验输入值，并将每次校正记入日志和 WebUI 提示：

- 可无损转换的类型（如整数写成字符串 `"20"`）：自动转换。
- 无法转换、不在 `options` 中或超出 `slider` 范围：回退为默认值。
- 校正后 `required` 字段仍为空：组件启动失败并指出字段路径。

旧配置字段重命名或数据迁移的 Go 钩子（`p.OnConfigLoad`）见[高级配置](../advanced/config.md)。
