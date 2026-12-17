---
title: Configuration schema
description: Types and properties in plugin_config_schema.json.
---

`plugin_config_schema.json` maps keys to fields in form display order. Adapters use the same format in `adapter_config_schema.json`.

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

Keys accept letters, numbers, `_`, and `-`.

## Types

| `type` | Value | Form | Accessor |
| --- | --- | --- | --- |
| `string` | Text | Single line, or dropdown with `options` | `String(key)` |
| `text` | Text | Multiline | `String(key)` |
| `int` | Integer | Number input | `Int(key)`, returns `int64` |
| `float` | Number | Number input | `Float(key)`, returns `float64` |
| `int` with `slider.range` enabled | `[lower, upper]` | Dual-handle slider | `IntRange(key)` returns two `int64` values |
| `float` with `slider.range` enabled | `[lower, upper]` | Dual-handle slider | `FloatRange(key)` returns two `float64` values |
| `date` | `YYYY-MM-DD` | Date picker | `Date(key)` returns a `time.Time` at midnight UTC on that date |
| `time` | `HH:MM` (24-hour clock, minute precision) | Time picker | `TimeOfDay(key)` returns a `time.Duration` since midnight |
| `datetime` | RFC 3339 string with a UTC offset, to the second | Date and time picker | `DateTime(key)` returns a `time.Time` with the stored offset |
| `bool` | Boolean | Toggle | `Bool(key)` |
| `list` | Strings | Editable rows, or multiselect with `options` | `Strings(key)` |
| `list` with `items` | Objects | Editable rows of child fields | `Objects(key)` |
| `object` | Child fields | Group | `Object(key)` |
| `dict` | Arbitrary key-value pairs | Key-value editor | `Dict(key)` |
| `template` | One option with its own fields | Selection with matching fields | `Template(key)` |
| `template_list` | Templates | Editable rows | `TemplateList(key)` |

The WebUI displays and edits `datetime` in the browser’s time zone and saves the corresponding offset. For example, a browser set to UTC shows `2026-12-15T09:00:00+08:00` as `01:00:00` on the same date. Minimum and maximum dates are currently unsupported.

## Struct binding {#bind}

`Config.Bind(dst any) error` reads only the fields you declare. Pass a non-nil pointer to a named or anonymous struct. Keep defaults, validation and secrets in the schema.

The example combines the [limits](#groups) and [feeds](#object-lists) declarations below:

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

The field name comes from the `config` tag first, then the name before the comma in a `json` tag, and finally the field name in snake case (`UserID` → `user_id`, `BaseURL` → `base_url`). Use `config:"API-Key"` for an exact key or `json:"api_url,omitempty"` for adjacent acronyms. Unexported fields and fields whose selected tag names them `-` keep their values.

Paths are relative to the current object and cross objects only. Index slices, look up dictionary keys and select templates in Go. `WithOverrides` still takes paths from the root, even on a nested view.

| Schema | Go field |
| --- | --- |
| `string`, `text`, `bool` | `string` or `bool`, including named types. Secrets use the same authorized values as the accessors. |
| `int` | Signed or unsigned integers, including named types, if the value fits. |
| `float` | `float64` or an exact `float32`. |
| Numeric ranges | `[2]T` with both bounds checked against the corresponding numeric type. |
| `date`, `datetime`, `time` | `time.Time` for dates and timestamps, `time.Duration` since midnight for clock times. Empty fields use the Go zero value. |
| `object` | A nested struct or a read-only `config.Config` view. |
| `list` | `[]string` for strings; `[]Feed` or `[]config.Config` for objects. |
| `dict` | `map[string]json.RawMessage` or a string-keyed map whose values decode without loss. Numbers in `any` use `json.Number`. |
| `template`, `template_list` | `config.Template` or `[]config.Template`. Check `Key()` before binding the selected fields. |

Each bind reads one snapshot. Returned slices, maps and raw bytes can be changed without affecting it. An error leaves the entire destination unchanged, even if the last list element failed.

## Properties

| Property | Applies to | Meaning |
| --- | --- | --- |
| `type` | All | Required |
| `description` | All | Form label; defaults to key |
| `hint` | All | Help text below label |
| `obvious_hint` | All | Highlight `hint` when true |
| `default` | Except `object` | Value when unset |
| `required` | `string`, `text`, `date`, `time`, `datetime`, `list`, `dict`, `template`, `template_list` | Require a nonempty value |
| `secret` | `string`, `text` | Sensitive value; excludes `default` and `options` |
| `options` | `string`, `list` without `items` | Allowed values |
| `labels` | Same | Display labels in option order |
| `options_from` | Same | Runtime choices; see [Dynamic options](#dynamic-options) |
| `slider` | `int`, `float` | ` {"min": 0, "max": 100, "step": 5}`; slider and allowed range |
| `slider.range` | `int`, `float` | Set to `true` to select an interval with two handles. See [Range sliders, dates, and times](#range-sliders-dates-and-times). |
| `editor_mode` | `string`, `text` | Use a code editor |
| `editor_language` | `string`, `text` | Editor language; defaults to `json` |
| `condition` | All | `{"other_key": value}`; show when the other field matches; affects display only |
| `invisible` | All | Hide from form |
| `items` | `object`, `list` | Child fields |
| `templates` | `template`, `template_list` | Available templates |
| `reload` | All fields | `"hot"` or `"restart"` (default); see [Hot configuration](../tutorial/config.md#apply-changes-without-restarting) |
| `profile` | Non-secret fields | Allow [session overrides](../advanced/profiles.md) |
| `example` | All | Preview replies in the form; see [Reply previews](#reply-previews) |

## Defaults

Fields always have a value. Unset fields use `default`; without one:

| Type | Value |
| --- | --- |
| `string`、`text` | `""` |
| Single-value `int`, `float` | `0` |
| `int`, `float` with `slider.range` enabled | `[min, max]` |
| `date`, `time`, `datetime` | `""`; the SDK returns the zero value of the corresponding Go type |
| `bool` | `false` |
| `list`, `template_list` | Empty |
| `dict` | Empty |
| `template` | No selection; `Key()` returns `""` |

## Examples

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

Both bounds may be equal: `min ≤ lower ≤ upper ≤ max`. Schema validation rejects invalid range, date, time, or datetime defaults. When loading configuration, the framework resets the entire range to its default if the bounds are reversed or either falls outside the slider limits. It never swaps the bounds. Malformed dates and times also revert to their defaults.

Pass the result of `c.Config()` to this function. Using a single-value accessor such as `Int` for a range, or `IntRange` for a single value, causes a panic that includes the field path.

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

### Dropdown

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

Stored values come from `options`; `labels` affect display only.

### Groups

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

### Object lists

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

### Templates

Use `template` when each choice needs different fields:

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

An unselected template has an empty `Key()`. Binding its inner fields fails. With `template_list`, loop over `c.Config().TemplateList("providers")` and switch on each item’s `Key()` separately. Different entries may choose different templates.

### Conditional display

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

`notify_session` appears only when `notify` is enabled.

## Dynamic options

Use `options_from` for runtime choices such as bot accounts:

```json
{
  "account": {
    "type": "string",
    "description": "Bot account",
    "options_from": { "source": "core.adapter_instances" }
  }
}
```

Built-in sources:

| `source` | Options | `filter` |
| --- | --- | --- |
| `core.adapter_instances` | Configured accounts | `adapter_id` |
| `core.chats` | Known sessions | `adapter_id`, `chat_type` (`private`, `group`, `channel`) |

```json
{ "options_from": { "source": "core.chats", "filter": { "chat_type": "group" } } }
```

Plugins can supply options:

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

Values remain ordinary strings. Configuration still loads if a choice later disappears, such as a deleted account. Handle unknown values in the plugin.

## Reply previews

`example` shows the effect while owners edit the form:

```json
{
  "greeting": {
    "type": "string",
    "default": "Hello",
    "example": { "input": "hello", "reply": "{greeting}, Alice!" }
  }
}
```

The form displays a conversation: `/hello` produces `Hello, Alice!`. Editing the value updates the preview.

- `input` is user input without a command prefix.
- `reply` is the bot reply; `{key}` uses the current form value.
- For images, use an array in `reply` and place images in the project `examples/` directory:

```json
"reply": [
  { "text": "{greeting}" },
  { "image": "examples/greeting.png", "alt": "A greeting card" }
]
```

Images may be PNG, JPEG, WebP or GIF, and the extension must match the content; `alonabot check`, `build` and `pack` verify references, and `pack` includes only referenced images.

- Refer to object fields as `{group.greeting}`; options with `labels` show the label in the current language.
- For templates, `{mode.$key}` is the selected template and `{mode.<template key>.<field>}` is one of its fields; unselected templates render as empty.
- Secrets, `list`, `dict`, `object` and `template_list` fields cannot be referenced. Write literal braces as `{{` and `}}`.
- A field can have several examples by making `example` an array. Add `condition` to show one only when it holds, for example `"condition": {"mode.$key": "simple", "enabled": true}`.

Translate examples under `config.<field>.example` in `i18n/<locale>.json`, mirroring the original shape and overriding `input`, `reply` and segment `text` or `alt` by position; omitted items keep the original, and a skipped array item is written as `{}`.

Previews display examples without executing the plugin.

## Translation

Write `description`, `hint`, and `labels` in English. Add translations under `config` in `i18n/<locale>.json`:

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

## Invalid values

During loading, the framework converts and validates values against the schema:

- Convertible types, such as the string `"20"` for a number, are converted.
- Unconvertible values, unknown options, and out-of-range slider values use defaults.
- A required field that remains empty fails startup with the field identified in the error.

Corrections are logged and shown in management.

### Troubleshoot binding errors {#bind-errors}

Binding reads already prepared values; it does not fix invalid paths or conversions by inserting defaults.

- `undeclared field`: check the schema and the view. On `Object("limits")`, use `per_user` instead of `limits.per_user`.
- `integer overflows uint16`: check the sign and range or use a wider type. For a lossy `float32` conversion, use `float64`.
- `feeds.2.url` refers to the third feed. Fix the element or its Go field type. The index is for diagnostics, not a valid input path.
- A blank template key means no option was selected. Check the key before binding. Avoid logging configuration data, including values of secret fields.

## Rename or remove fields

Old values remain in configuration after a field is renamed or removed. To move them to a new key, use `OnConfigLoad`:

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

It runs on every load, so make changes idempotent. Keep this callback limited to configuration processing, without database or network access.
