---
title: Configuration schema
description: Declarative field types, properties, and JSON examples for plugin_config_schema.json and adapter_config_schema.json.
---

`plugin_config_schema.json` is a JSON object mapping field keys to declarations in form display order. Adapters use the same format in `adapter_config_schema.json`. Keys accept ASCII letters, digits, `_`, and `-`.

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

For Go SDK usage—struct binding (`Config.Bind`), dynamic option handlers (`p.ConfigOptions`), migration hooks (`p.OnConfigLoad`), Profile overrides, and reply preview DSL—see [Advanced configuration](../advanced/config.md).

## Types

| `type` | Stored value | Form control | Go accessor |
| --- | --- | --- | --- |
| `string` | Text | Single line, or dropdown with `options` | `String(key)` |
| `text` | Text | Multiline input | `String(key)` |
| `int` | Integer | Number input | `Int(key)` (`int64`) |
| `float` | Number | Number input | `Float(key)` (`float64`) |
| `int` with `slider.range` | `[lower, upper]` | Dual-handle slider | `IntRange(key)` |
| `float` with `slider.range` | `[lower, upper]` | Dual-handle slider | `FloatRange(key)` |
| `date` | `YYYY-MM-DD` | Date picker | `Date(key)` (midnight UTC `time.Time`) |
| `time` | `HH:MM` (24-hour) | Time picker | `TimeOfDay(key)` (`time.Duration`) |
| `datetime` | RFC 3339 with UTC offset (to the second) | Date and time picker | `DateTime(key)` (`time.Time` with offset) |
| `bool` | Boolean | Toggle | `Bool(key)` |
| `list` | String array | Editable rows, or multiselect with `options` | `Strings(key)` |
| `list` with `items` | Object array | Editable rows of child fields | `Objects(key)` |
| `object` | Child field object | Group | `Object(key)` |
| `dict` | Arbitrary key-value object | Key-value editor | `Dict(key)` |
| `template` | Selected template and its fields | Selector with per-template fields | `Template(key)` |
| `template_list` | Array of templates | Editable template rows | `TemplateList(key)` |

WebUI displays and edits `datetime` in the browser timezone and saves the corresponding offset (for example `2026-12-15T09:00:00+08:00`).

## Properties

| Property | Applies to | Meaning |
| --- | --- | --- |
| `type` | All | Required field type |
| `description` | All | Form label; defaults to the field key |
| `hint` | All | Help text shown below the label |
| `obvious_hint` | All | Highlight `hint` prominently when `true` |
| `default` | All except `object` | Value used when unset |
| `required` | `string`, `text`, `date`, `time`, `datetime`, `list`, `dict`, `template`, `template_list` | Reject empty values |
| `secret` | `string`, `text` | Sensitive value; cannot be combined with `default`, `options`, `options_from`, or `profile` |
| `options` | `string`, `list` without `items` | Allowed values |
| `labels` | Same | Display labels matching `options` by index |
| `options_from` | Same | Runtime option source (`{"source": "...", "filter": {...}}`) |
| `slider` | `int`, `float` | `{"min": 0, "max": 100, "step": 5}`, optional `"range": true` for dual-handle intervals |
| `editor_mode` | `string`, `text` | Render a code editor when `true` |
| `editor_language` | `string`, `text` | Code editor syntax language; defaults to `json` |
| `condition` | All | `{"sibling_key": expected_value}`; the field is shown, and `required` enforced, only when matched. See [Conditional display](#conditional-display) |
| `invisible` | All | Hide from the WebUI form while keeping schema validation and loading |
| `items` | `object`, `list` | Child field declarations |
| `templates` | `template`, `template_list` | Template map (each entry has `name`, `items`, optional `hint`, `display_item`, `hide_hint_in_list`) |
| `reload` | All | `"hot"` or `"restart"` (default); see [Hot configuration](../tutorial/config.md#apply-changes-without-restarting) |
| `profile` | Non-secret fields | `true` allows this field to be overridden in a component [preset](../usage/profiles.md#presets) shared by one or more Profiles |
| `example` | All | Live form reply preview declaration; see [Advanced configuration](../advanced/config.md) |

## Defaults

Unset fields use `default`; without one, Core fills type-specific implicit defaults:

| Type | Implicit default |
| --- | --- |
| `string`, `text` | `""` |
| Single-value `int`, `float` | `0` |
| Range `int`, `float` (`slider.range: true`) | `[min, max]` |
| `date`, `time`, `datetime` | `""` (Go zero value) |
| `bool` | `false` |
| `list`, `template_list` | `[]` |
| `dict` | `{}` |
| `template` | Unselected (`Key()` is `""`) |

## Schema examples

### Range sliders, dates, and times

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

Bounds must satisfy `min <= lower <= upper <= max`. If reversed or out of bounds at load time, the entire interval reverts to its default (bounds are never swapped).

### Dropdown and multiselect list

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

Stored values come from `options`; `labels` affect display only.

### Groups, object lists, and key-value dicts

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

### Templates and template lists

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

`display_item` selects a child `string` field path to label collapsed rows in a `template_list`. A template's `hint` appears under its name; set `"hide_hint_in_list": true` to leave it out of the list.

### Conditional display

Use `condition` to show a field only when sibling fields have specific values. In this connection example, `url` appears only in forward mode, and `cert` only in reverse mode with `tls` on:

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

- **Only sibling fields can be referenced**, meaning fields declared in the same `{}`. Fields inside `items` or a template cannot reference outer fields.
- **Values must be exactly equal**, and the type must match the referenced field. Unset fields compare by their default.
- **With several keys, all must match.** "Any of", "not equal", and numeric comparisons are not supported. For mutually exclusive groups of fields, use a [`template`](#templates-and-template-lists).
- **Only values are compared, not whether the referenced field is visible.** That is why `cert` lists both `mode` and `tls`: otherwise a `tls` left on would keep it visible after switching back to forward mode.

When the condition is not met:

| Item | Behavior |
| --- | --- |
| Form | The field is not shown |
| Saved value | Kept, and shown again when the condition matches |
| `required` | Not enforced |
| Type and `options` | Still checked |
| Go code | Can still read the value, so check the controlling field such as `mode` first |

`alonabot check` reports a condition that references a missing sibling or uses a value of the wrong type.

### Code editor, prominent hints, and hidden fields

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

### Dynamic option sources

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

| Built-in `source` | Stored value | Supported `filter` keys |
| --- | --- | --- |
| `core.adapter_instances` | Configured Adapter instance name | `adapter_id` |
| `core.chats` | Full conversation SID | `adapter_id`, `chat_type` (`private`, `group`, `channel`) |

For implementing custom plugin option providers (`p.ConfigOptions`) in Go, see [Advanced configuration](../advanced/config.md).

## Translation

Write `description`, `hint`, and `labels` in English in the schema, and provide translations under `config` in `i18n/<locale>.json`:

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

## Validation and automatic correction

During configuration load, values are coerced and validated against the schema, with every correction logged and surfaced in WebUI:

- Convertible values (such as `"20"` for an `int`) are converted automatically.
- Unconvertible values, unknown `options`, and out-of-range `slider` values revert to defaults.
- A `required` field that remains empty fails component startup and identifies the field path.

For renaming or migrating fields in Go (`p.OnConfigLoad`), see [Advanced configuration](../advanced/config.md).
