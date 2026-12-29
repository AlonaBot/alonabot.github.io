---
title: Config SDK advanced
description: Struct binding, per-conversation overrides, saving config from code, dynamic options, reply preview DSL, and startup config migration.
---

This page covers reading, binding, overriding, saving, and migrating plugin configuration in Go. For the full schema reference (types, defaults, and attributes), see [Configuration schema](../reference/config-schema.md). For operator CLI and WebUI profile management, see [Profiles and policies](../usage/profiles.md).

## Struct binding {#bind}

`Config.Bind(dst any) error` reads one consistent snapshot of the current view into a non-nil struct pointer, loading only the fields declared on that struct. Defaults, validation, and secrets stay in `plugin_config_schema.json`:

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

Field paths resolve from the `config` tag first, then the name before the first comma in the `json` tag, and otherwise convert the Go field name to `snake_case` (`UserID` → `user_id`, `BaseURL` → `base_url`). Unexported fields and fields tagged `"-"` are left untouched.

| Schema type | Go field type |
| --- | --- |
| `string`, `text`, `bool` | `string`, `bool` (named types supported); secrets use their authorized values |
| `int` | Signed or unsigned integer wide enough for the value (named types supported) |
| `float` | `float64`, or `float32` when exact |
| Range slider (`slider.range`) | `[2]T`, bounds checked against `T` |
| `date`, `datetime` | `time.Time` (empty value maps to zero) |
| `time` | `time.Duration` since midnight (empty value maps to zero) |
| `object` | Nested struct or read-only `config.Config` child view |
| `list` | `[]string`, `[]Feed`, or `[]config.Config` |
| `dict` | `map[string]json.RawMessage` or lossless string-keyed map (numbers in `any` decode as `json.Number`) |
| `template`, `template_list` | `config.Template` or `[]config.Template`; check `Key()` before binding inner fields |

Each `Bind` call reads a single revision snapshot. Mutating returned slices, maps, or raw bytes does not affect the config. If any field fails conversion, `dst` keeps its prior value unchanged.

### Temporary override views (`WithOverrides`)

`WithOverrides` returns a new snapshot view with profile overrides applied, without changing the original view or active Profile. **Override keys always start at the schema root**, even when called on a child `Object(...)` view:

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

Every overridden key must be marked `"profile": true` in the schema.

### Troubleshoot bind errors {#bind-errors}

`Bind` reads prepared values and never substitutes defaults to hide path or type mistakes:

- `undeclared field`: Check the schema against your view root; on `Object("limits")`, use `per_user` instead of `limits.per_user`.
- `integer overflows uint16`: Check sign and bounds or use a wider integer type; switch to `float64` if `float32` loses precision.
- `feeds.2.url`: Points to `url` on the third list element. Indexes appear only in diagnostics and cannot be written into paths.
- An empty template `Key()` means no template is selected; check `Key()` before calling `Bind`. Never log config or secret values while debugging.

## Overridable fields {#overridable-fields}

Mark non-secret fields that may vary by conversation with `"profile": true`:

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

The `"reload": "hot"` field requires registering `p.OnConfigChanged` before startup. See the [hot reload example](../tutorial/config.md). `c.Config()` automatically returns the effective value for the active conversation's Profile. For creating and assigning Profiles in CLI or WebUI, see [Profiles and policies](../usage/profiles.md).

| Accessor | Where to use | Effective value |
| --- | --- | --- |
| `c.Config()`, `p.Config(c)` | Inside a handler | Snapshot taken at invocation start, including this component’s preset overrides |
| `p.Config()` | Startup and background tasks | Component base configuration |
| `p.Config(presetID)` | Named preset | Current values by component preset ID, falling back to base values if absent |

- **Good candidates**: Per-message limits, feature flags, reply styles, and model choices.
- **Avoid marking**: Startup settings read via `p.Config()` in `OnStart` (database URLs, background intervals) and `"secret": true` fields (disallowed by Core).
- **Per-call stability**: `c.Config()` stays constant throughout one handler call; administrator edits take effect on the next message.
- **Disabling per conversation**: When a Profile disables a plugin, its commands, text matchers, and event handlers are skipped in matching conversations while scheduled tasks and incoming RPC services keep running.

## Save config from code (`UpdateConfig`) {#update-config}

Choose a target with `UpdateConfig`, chain `Set` or `Reset`, then call `Apply()` once and check the error. This admin command edits the preset selected for this component in the current conversation. It affects every Profile sharing that preset.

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

- `p.UpdateConfig(c)` targets the component preset in the invocation context and preserves cancellation and deadlines. With no named preset, it writes to the base configuration.
- `p.UpdateConfig(presetID)` accepts an existing **preset ID** for this component. Use `p.UpdateConfig()`, `nil`, an empty string or `"default"` for base configuration.
- For a named preset, Core writes fields marked `"profile": true` to that preset and routes global fields to base configuration. Base changes must support hot reload. In a mixed update, Core applies base changes first.
- `Set("limits.per_user", 0)` writes zero. `Reset("limit")` removes a preset override or restores the schema default in base configuration.
- **Lists are replaced as a whole**: Bind the full list, edit it, then save. To clear a secret in a template list, call `row.WithString("key", "")` and put the returned row back into the list.

| Return value | Meaning |
| --- | --- |
| `nil` | Applied and saved |
| `*config.SyncError` (check with `errors.As`) | At least one change was committed. Before retrying, check `ChangedPaths` for saved fields and `Revision` for the active base revision. Preset-only writes leave the base revision unchanged |
| `errcode.InvalidArgument` | A field is undeclared or its value is invalid |
| `errcode.FailedPrecondition` | The change needs a restart, an administrator has unapplied edits, or another operation just updated the config |

A base configuration update can run `OnConfigLoad` and `OnConfigChanged` before `Apply()` returns. Release locks needed by those callbacks first and avoid saving from inside them. Both `c.Config()` and `p.Config(c)` keep the current handler’s original snapshot.

## Dynamic options {#dynamic-options}

When valid choices are known only at runtime, attach `options_from` to a `string` or string `list` field:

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

Built-in sources:

| `source` | Options returned | Supported `filter` keys |
| --- | --- | --- |
| `core.adapter_instances` | Configured Adapter instances | `adapter_id` |
| `core.chats` | Seen conversations (stored value is full SID) | `adapter_id`, `chat_type` (`private`, `group`, `channel`) |

Serve custom plugin-provided options with `p.ConfigOptions`:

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

When `q.Values` is non-empty, return labels for those stored values; during search, filter by `q.Search`, cap at `q.Limit`, and set `page.More = true` when more entries exist.

## Reply preview {#reply-preview}

Add `example` to a schema field so operators see a live preview in WebUI while editing settings (display-only; the plugin is not executed):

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

- Omit the command prefix in `input`. `reply` accepts a string or an array of text/image parts.
- Place preview images under `examples/` (PNG, JPEG, WebP, or GIF matching their file extension). `alonabot check`, `build`, and `pack` validate references, and `pack` includes only referenced images.
- Placeholders support `{field}`, nested objects `{group.field}`, template selection `{mode.$key}`, and template fields `{mode.<templateKey>.<field>}` (empty when unselected). Fields with `labels` render the active locale label. Escape literal braces as `{{` and `}}`. Secrets, `list`, `dict`, `object`, and `template_list` cannot be interpolated.
- Multi-example arrays accept `condition` objects (for example `{"mode.$key": "simple", "enabled": true}`) to show matching previews only.

Localize previews under `config.<field>.example` in `i18n/<locale>.json` using the same shape, overriding `input`, `reply`, or part `text`/`alt` by position (use `{}` to skip an array entry):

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

## Startup config migration (`OnConfigLoad`) {#config-migration}

Removed or renamed fields stay harmlessly in saved user configs. To migrate old keys into new ones at load time, register `p.OnConfigLoad`:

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

`OnConfigLoad` runs on every config load; keep it idempotent and pure (no database or network I/O).
