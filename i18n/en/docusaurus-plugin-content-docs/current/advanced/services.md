---
title: Plugin collaboration
description: Call another plugin's functionality or broadcast notifications.
---

Core can launch plugins in separate processes or load them in-process. Use these APIs to call another plugin or broadcast a notification:

| API | Suitable for | Behavior |
| --- | --- | --- |
| Typed RPC | Calls that need a result | Request-response; fails when the provider is not running |
| Broadcast | Notifications that something happened | Fire-and-forget; no error if nobody receives it |

## Query message history {#message-history}

`sdk/history` reads the [shared archive enabled per profile](profiles.md#message-archive). Use `sdk/conversation` for private plugin entries. In a message handler, query the current session in ascending time and record key order:

```go
q := history.QueryRequest{Session: c.Session(), Limit: 20}
page, err := history.Query(c, q)
if err != nil {
    return err
}
return c.Reply(fmt.Sprintf("Records on this page: %d", len(page.Records)))
```

- `Query` accepts `SenderID`, `Keyword`, `SegmentType`, and a half-open interval `[Since, Until)`. When `page.Next` is non-nil, set `q.After = page.Next` and repeat with unchanged filters. A disabled archive returns `errcode.FailedPrecondition`.
- `history.Get(c, c.Session(), "42")` looks up a platform message ID. Recalled records have `Deleted` set and an empty chain. Missing records return `errcode.NotFound`.
- `history.SupportsPull(c, c.Session())` checks the instance and chat type. If supported, call `history.Pull(c, history.PullRequest{Session: c.Session()})` for [one platform page](../develop/adapter.md#history-reader). Pass `NextToken` as `Token` for the next page. Pull works with archiving off and stores results when enabled. Unsupported chats return `errcode.Unsupported`. Check for a partial page even on error.
- `history.ClearCurrent(c)` immediately clears archived content for the current chat. Core checks who initiated the active chat call and returns `errcode.PermissionDenied` for non-admins. Tool calls can only read the current session and cannot clear it.

Local `Query` results exclude recalled messages. `page.Next == nil` means you have read all matching local records. `page.Coverage.Gap` reports how many archive writes failed since startup or the last clear and when the first and last failures occurred.

For platform history, use `page.NextToken` to continue `Pull`. Check `page.Coverage.Complete` to see whether the platform confirmed full coverage.

## Typed RPC

For example, a weather plugin provides a lookup that a todo plugin calls.

### Declare

Place the service declaration in a shared package imported by both plugins:

```go title="alonabot-plugin-weather/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/rpc"

type QueryIn struct {
	City string `json:"city"`
}

type QueryOut struct {
	Summary string `json:"summary"`
}

var Query = rpc.JSON[QueryIn, QueryOut]("alonabot-plugin-weather/query")
```

Service names use `provider-plugin-ID/service-name` format.

- Input and output types must be package-level named, non-generic types; `alonabot build` checks this and reports the location.
- Run `alonabot build` after changing fields. For incompatible changes, add a `SchemaVersion() uint32` method and raise the version; without it the version is 1.
- If you already have Protobuf definitions, declare with `rpc.Proto` and use `proto.Message` input and output.

### Provide

```go title="alonabot-plugin-weather/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-weather"})
	p.RPC(api.Query).Access(rpc.AccessPublic).
		Handle(func(c *sdk.RPCContext, in api.QueryIn) (api.QueryOut, error) {
			return api.QueryOut{Summary: "Sunny in " + in.City}, nil
		})
	return p
}
```

### Call

```go title="alonabot-plugin-todo/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	type WeatherArgs struct {
		City string `arg:"city"`
	}
	p.Command("weather").Handle(func(c *sdk.CommandContext, args WeatherArgs) error {
		out, err := api.Query.Call(c, api.QueryIn{City: args.City})
		if err != nil {
			return err
		}
		return c.Reply(out.Summary)
	})
	return p
}
```

```text
> /weather Tokyo
Sunny in Tokyo
```

When the input does not match the declaration, the provider's Handler does not run and the caller gets `INVALID_ARGUMENT` (`invalid service input`); when the output does not match, the caller gets `INTERNAL` (`invalid service output for "<service>"`).

### Access control

These rules apply to plugin callers.

| `Access(...)` | Callers |
| --- | --- |
| `rpc.AccessPrivate` | This plugin only (default) |
| `rpc.AccessAllowlist, "plugin-ID", ...` | This plugin and listed plugins |
| `rpc.AccessPublic` | Activated plugins |

In the provider Handler, `c.User()` remains the original sender, so `.Permission(...)` applies normally. `c.Session()` and `c.ChatType()` preserve the original message’s session and chat type. Without an inbound event, `c.ChatType()` returns `message.ChatUnspecified`. `c.Caller()` identifies the calling plugin.

### Handle an unavailable provider

`Call` returns an error if the weather plugin is absent or disabled. Let the todo plugin remain usable:

```go
	out, err := api.Query.Call(c, api.QueryIn{City: args.City})
	if errcode.Of(err) == errcode.Unavailable || errcode.Of(err) == errcode.NotFound {
		return c.Reply("Weather is not available.")
	}
	if err != nil {
		return err
	}
	return c.Reply(out.Summary)
```

### Streaming RPC and discovery

Declare incremental output with `rpc.StreamJSON[In, Delta, Out]` and register it with `p.RPCStream(stream)`. The handler receives `*sdk.RPCContext`, the input, and a `func(Delta) error` callback. Return callback errors to stop streaming. The caller passes a callback to `Call` and receives the final result and error after the stream. Use `rpc.Discover(c, rpc.Filter{...})` to find RPCs visible to the caller by Schema ID and version without waking providers.

## Broadcasts

### Declare and publish

```go title="alonabot-plugin-todo/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/pubsub"

type ItemDone struct {
	User string `json:"user"`
	Text string `json:"text"`
}

var Done = pubsub.Topic[ItemDone]("alonabot-plugin-todo/done")
```

```go title="alonabot-plugin-todo/plugin.go"
	_, err := api.Done.Publish(c, api.ItemDone{User: c.User(), Text: text})
```

Plugins can publish only events prefixed with their own ID.

### Subscribe

In another plugin, call `register(p)` from `New()`:

```go
import (
	"log/slog"

	"example.com/alonabot-plugin-todo/api"
	"github.com/AlonaBot/AlonaBot/sdk"
)

func register(p *sdk.Plugin) {
	p.Subscribe(api.Done).Handle(func(c *sdk.SubscriptionContext, e api.ItemDone) error {
		slog.Info("item done", "user", e.User)
		return nil
	})
}
```

Subscription callbacks run in registration order. Keep them short so queued work leaves room for incoming calls.

### Delivery behavior

Broadcasts are dropped if a subscriber is stopped or cannot keep up. The publisher receives no delivery result. **Use RPC when you need a result.**

Subscription Handlers have no current message session. Use `c.SendTo` to send messages.

## Register an AI tool

Register a tool in the weather plugin’s `New` function so [Agent](../usage/agent.md) can look up the weather in a conversation. Keep a separate `p.RPC(method)` call if other plugins need the typed RPC. Both handlers can share the same lookup function.

```go
import "github.com/AlonaBot/AlonaBot/sdk/tool"

p.Tool("query").Description("Query the weather of a city").
	DefaultPolicy(tool.DefaultAllow).Effect(tool.ReadOnly).Access(tool.AccessPublic).
	Handle(func(_ *sdk.ToolContext, in api.QueryIn) (api.QueryOut, error) {
		return api.QueryOut{Summary: "Sunny in " + in.City}, nil
	})
```

The tool’s full name is `alonabot-plugin-weather/query` (`plugin_id/name`). `DefaultAllow` permits direct calls. Use `DefaultConfirm` for tools that write (`tool.Write`) or delete (`tool.Destructive`) data. Owners can override the default in WebUI. Use `.Access(tool.AccessAllowlist, "plugin-id")` to restrict callers, `.Permission(...)` to check user permissions, and `.Reentrant()` for controlled reentry. End each tool registration with one `Handle`. Startup reports the tool name if the handler is missing or registered twice.

### AI tool visibility

When Agent enables tool search, plugin tools are deferred by default. The model initially sees only `ToolSearch` and uses it to find a tool, load its full definition, and call it when needed.

- `.Visible()` always shows the full tool definition up front.
- `.Visible(check)` evaluates the current caller and session on each `tool.List` call. Only `true` shows the definition up front. If the check returns `false`, fails, or times out, or the provider is asleep, the model can still find and call the tool through `ToolSearch`.

Administrators can still disable the tool through tool policy. Keep checks read-only and avoid calling `tool.List` inside them.

For example, show the weather tool up front in private chats or when the caller is a bot administrator. This registration function uses `sdk`, `sdk/visible`, and `sdk/permission`:

```go
func registerWeather(p *sdk.Plugin) {
    p.Tool("weather").Description("Query the weather of a city").
        Visible(visible.Any(visible.Private(), visible.Has(permission.Admin))).
        Handle(func(_ *sdk.ToolContext, in struct{ City string `json:"city"` }) (string, error) {
            return "Sunny in " + in.City, nil
        })
}
```

`sdk/visible` provides `Private()` for private chats, `Group()` for group chats, `Has(p)` for a required permission, and `FromAdapterIDs(ids...)` for any matching Adapter ID. Use `Any(...)` to require at least one match or `All(...)` to require every check to pass.

Write a custom `sdk.VisibilityCheck` when the condition depends on plugin state. For example, show the city lookup tool up front only when the plugin has a default city for the current Adapter:

```go
func registerCity(p *sdk.Plugin) {
    cities := map[string]string{"telegram": "Tokyo"}
    p.Tool("default_city").Description("Look up the default city for this adapter").
        Visible(func(c *sdk.VisibilityContext) (bool, error) {
            return cities[c.AdapterID()] != "", nil
        }).
        Handle(func(c *sdk.ToolContext, _ struct{}) (string, error) {
            if city := cities[c.AdapterID()]; city != "" {
                return city, nil
            }
            return "No default city configured.", nil
        })
}
```

### Call tools from a plugin

Plugins can also call tools under the policy the owner set:

- `tool.List(c)` — Tools available in the current session; `Effect` is the declared category
- `tool.Invoke(c, "pluginID/tool-name", args)` — Call a tool. A deny policy returns `PERMISSION_DENIED`; when confirmation is required, the framework first posts a confirmation with Allow and Deny buttons in the current session, and a denial returns `PERMISSION_DENIED` while a timeout returns `DEADLINE_EXCEEDED`
- `tool.Authorize(c, operation, summary, effect)` — Check the policy for a plugin operation. The default is `allow`. `confirm` shows `summary` and waits for a decision. `deny` returns `PERMISSION_DENIED`. Proceed when the call returns nil

All three must run inside a Handler or its continuation. When the platform has no buttons, calls that need confirmation return `UNSUPPORTED`.

Owners can set an operation to `confirm` or `deny` in WebUI tool policies. An operation policy applies independently of `tool.DefaultConfirm` on a registered Agent tool.

For example, check the `todo.clear` policy from the Handler before clearing completed items. `clearCompleted` is the plugin’s own delete function. Set `todo.clear` to `confirm` in WebUI to prompt before each execution.

```go
if err := tool.Authorize(c, "todo.clear", "Clear completed to-do items", tool.Destructive); err != nil {
    return err
}
return clearCompleted(c)
```

### Require interactive confirmation

Use `tool.RequireConfirmation(c, operation, summary, effect)` when every execution needs a trusted interactive user's confirmation, including when policy is `allow`. Policy `deny` still rejects the operation. Run the side effect only after confirmation succeeds.

## Manage components as an administrator

Call `sdk/packages` from an active Handler. Core checks whether the actor who sent the original message is a Core administrator.

- `packages.List(c)` — Installed components sorted by ID, including version, role, source, and enabled state
- `packages.Install(c, "owner/repo")` — Install a component from GitHub Releases and return component information, affected items, and any error. Preserve returned results even when an error is present

The install request counts as the administrator’s consent to trust the source and replace a component of the same kind. If you expose this as a chat command, show the administrator the repository and the component that may be replaced before submitting the install.

For example, register `/components` in `New` so Core administrators can view component IDs and versions. This uses `sdk/packages` and Go’s standard `strings` package.

```go
p.Command("components").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
    installed, err := packages.List(c)
    if err != nil {
        return err
    }
    if len(installed) == 0 {
        return c.Reply("No installed components.")
    }
    lines := make([]string, 0, len(installed))
    for _, item := range installed {
        lines = append(lines, item.ID+" "+item.Version)
    }
    return c.Reply(strings.Join(lines, "\n"))
})
```

## Testing

Load both plugins in the same test:

```go
h := plugintest.New(t).Plugin(weather.New()).Plugin(todo.New()).Start()
alice := plugintest.User{ID: "alice"}
h.Text(plugintest.Private(alice.ID), alice, "/weather Tokyo").RequireReply(t, "Sunny in Tokyo")
```
