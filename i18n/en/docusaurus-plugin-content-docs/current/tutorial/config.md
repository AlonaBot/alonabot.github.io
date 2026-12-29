---
title: Configuration
description: Declare configuration fields, read values, and store secrets.
---

Configuration gives bot owners settings they can adjust. Add a per-user todo limit to the plugin.

## Declare fields

Declare each configuration field as a key in `plugin_config_schema.json`:

```json title="plugin_config_schema.json"
{
  "limit": {
    "type": "int",
    "description": "Maximum items per user",
    "default": 20,
    "profile": true
  }
}
```

`description` appears in the management form; write it in English. `default` supplies the value when unset.

`"profile": true` lets you set different limits in [presets](../usage/profiles.md#presets). If two groups use presets with limits of 20 and 50, the same `c.Config().Int("limit")` call reads the appropriate value in each group.

## Read values

Reuse `AddArgs` from [Commands](commands.md) and read the limit with `c.Config()` in the handler:

```go
	todo.Command("add").Description("Add a to-do item").
		Handle(func(c *sdk.CommandContext, args AddArgs) error {
			limit := c.Config().Int("limit")
			return c.Reply(fmt.Sprintf("Added: %s (limit %d)", args.Text, limit))
		})
```

```text
> /todo add buy milk
Added: buy milk (limit 20)
```

For nested settings, use a dotted path for one value or bind the fields you need together. For example, declare these limits instead of the single `limit` field above:

```json title="plugin_config_schema.json"
{
  "limits": {
    "type": "object",
    "items": {
      "per_user": { "type": "int", "default": 20 },
      "per_chat": { "type": "int", "default": 100 }
    }
  }
}
```

Inside a Handler, `c.Config().Int("limits.per_user")` returns `20` by default. To read both limits from one snapshot:

```go
var limits struct {
    PerUser int
    PerChat int
}
if err := c.Config().Object("limits").Bind(&limits); err != nil {
    return err
}
return c.Reply(fmt.Sprintf("Per user: %d, per chat: %d", limits.PerUser, limits.PerChat))
```

`Object("limits")` makes field names relative to that object. `PerUser` maps to `per_user`. You can omit fields you don't use. See [struct binding](../advanced/config.md#bind) for tags, lists and templates. The remaining examples use the original `limit` field.

## Change a value

During development, values are stored in `data/plugins/alonabot-plugin-todo/config.json`:

```json title="data/plugins/alonabot-plugin-todo/config.json"
{ "limit": 3 }
```

Saving restarts the plugin automatically:

```text
> /todo add buy milk
Added: buy milk (limit 3)
```

In a deployed bot, owners edit the form on the WebUI plugin page. After the plugin first starts successfully, its configuration is also exported to `plugins/<plugin ID>/config.json` under the data directory (secrets are stored as references); edit the file and run `alonabot plugin reload <plugin ID>` to apply it.

The WebUI lists leftover fields from removed or renamed options so owners can clean them up in one step.

## Field types

| `type` | Accessor | Value |
| --- | --- | --- |
| `string` | `String(key)` | Single-line text |
| `text` | `String(key)` | Multiline text |
| `int` | `Int(key)` | Integer, returned as `int64` |
| `float` | `Float(key)` | Floating-point number |
| `bool` | `Bool(key)` | Toggle |
| `list` | `Strings(key)` | List of strings |
| `object` | `Object(key)` | Nested configuration; read children with the same accessors |

An undeclared path or a mismatched accessor, such as `String` for an `int`, causes a panic with the field path. `Bind` returns an error instead and leaves the destination unchanged.

To show a field only after a switch is on, add a `condition` such as `"condition": { "notify": true }`; see [Conditional display](../reference/config-schema.md#conditional-display).

For field properties and additional types such as lists, selections, and templates, see [Configuration schema](../reference/config-schema.md).

## Secrets

Mark sensitive fields such as API keys with `"secret": true`:

```json title="plugin_config_schema.json"
{
  "limit": { "type": "int", "description": "Maximum items per user", "default": 20, "profile": true },
  "api_key": { "type": "string", "description": "API key", "secret": true }
}
```

`c.Config().String("api_key")` returns the original value. WebUI masks it by default. Signed-in users can [show it in the form](../usage/webui.md#saved-secrets). Diagnostic exports redact secrets by default. Secret fields cannot declare a `default`.

Keep secrets out of logs and error messages.

## Read during startup

Outside a Handler, use `p.Config()`, for example to establish a connection during startup:

```go
	p.OnStart(func(ctx context.Context) error {
		slog.Info("todo plugin starting", "limit", p.Config().Int("limit"))
		return nil
	})
```

`OnStart` runs once on each plugin startup. See [Lifecycle callbacks](../advanced/hooks.md#lifecycle-callbacks). `p.Config()` is available from `OnStart`; calling it in `OnConfigLoad` or earlier panics.

## Translate field descriptions

```json title="i18n/zh-CN.json"
{
  "config": {
    "limit": { "description": "每人最多几条待办" },
    "api_key": { "description": "API 密钥" }
  }
}
```

## Apply changes without restarting

For fields read directly by handlers, declare `"reload":"hot"` and register `OnConfigChanged` in `New`. This example adds to the existing plugin `p` and imports `sdk/config`:

```json title="plugin_config_schema.json"
{ "limit": { "type": "int", "default": 20, "profile": true, "reload": "hot" } }
```

```go
p.OnConfigChanged(func(ctx context.Context, change config.Change) error {
    var next struct{ Limit int }
    if err := change.New.Bind(&next); err != nil {
        return err
    }
    // Use next.Limit when updating resources that depend on the limit.
    return nil
})
```

`config.Change` includes `Old`, `New`, `ChangedPaths`, `PreviousRevision`, and `Revision`. Update any runtime resources from `change.New`; on error keep the old runtime state. SDK publishes the new snapshot after success. In-flight handlers keep their frozen configuration.

`Bind` never retains the destination pointer. Rebind in the callback or in the next Handler. `p.Config()` reads base values; `c.Config()` includes the current [profile](../usage/profiles.md). A saved subplugin view resolves the current base once per bind. Nested views from an earlier bind keep that snapshot.

For dynamic options, custom config pages, and advanced binding, see [Advanced config & dynamic fields](../advanced/config.md).

The default policy is `restart`. WebUI applies edits when you click Save. If all fields in a submission are `hot`, Core invokes one hot callback. Mixed changes take effect together through a restart. Explicit `alonabot plugin reload` still uses a candidate generation.

An admin command can call `p.UpdateConfig(c).Set("limit", 50).Apply()` to edit the current preset. Handle the returned error as shown in [Save config from code](../advanced/config.md#update-config).

Next: [Storing data](storage.md).
