---
title: Plugin collaboration
description: Call another plugin with typed RPC or broadcast notifications with PubSub.
---

Core can run plugins in isolated processes or load them in-process. Plugins collaborate through two mechanisms:

| Mechanism | Best for | Behavior |
| --- | --- | --- |
| Typed RPC | Calls that need a result or streamed progress | Request-response with schema validation; fails if the provider is not running |
| Broadcast (PubSub) | Announcing that something happened | Fire-and-forget; succeeds even with no active subscribers |

For other cross-component APIs, see [AI Tools](tools.md) and [Package Management](packages.md).

## Typed RPC {#typed-rpc}

In the example below, a weather plugin provides a lookup RPC and a todo plugin calls it.

### Declare

Place the RPC contract in a shared package imported by both provider and caller:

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

Targets use the form `provider_plugin_id/service_name` (a provider registering its own method may use the local shorthand `/service_name`).

- Input and output types must be package-level named non-generic types; `alonabot build` extracts and validates their JSON schemas.
- For breaking field changes, implement `SchemaVersion() uint32` on the type and bump the version (defaults to `1`):

```go
func (QueryIn) SchemaVersion() uint32 { return 2 }
```

- When you already have Protobuf definitions, declare the method with `rpc.Proto` using concrete `proto.Message` pointer types:

```go title="alonabot-plugin-weather/api/proto.go"
package api

import (
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
	"google.golang.org/protobuf/types/known/emptypb"
	"google.golang.org/protobuf/types/known/wrapperspb"
)

var Status = rpc.Proto[*emptypb.Empty, *wrapperspb.StringValue]("alonabot-plugin-weather/status")
```

### Provide {#provide}

```go title="alonabot-plugin-weather/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-weather"})
	p.RPC(api.Query).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, in api.QueryIn) (api.QueryOut, error) {
			return api.QueryOut{Summary: "Sunny in " + in.City}, nil
		})
	return p
}
```

### Call and handle missing providers

When the provider is not installed or enabled, `Call` returns `errcode.Unavailable` or `errcode.NotFound`. Handle these gracefully so your plugin degrades cleanly:

```go title="alonabot-plugin-todo/plugin.go"
package plugin

import (
	"example.com/alonabot-plugin-weather/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	type WeatherArgs struct {
		City string `arg:"city"`
	}
	p.Command("weather").Handle(func(c *sdk.CommandContext, args WeatherArgs) error {
		out, err := api.Query.Call(c, api.QueryIn{City: args.City})
		if errcode.Of(err) == errcode.Unavailable || errcode.Of(err) == errcode.NotFound {
			return c.Reply("Weather service is unavailable.")
		}
		if err != nil {
			return err
		}
		return c.Reply(out.Summary)
	})
	return p
}
```

Invalid input prevents the provider handler from running and returns `errcode.InvalidArgument`; invalid output returns `errcode.Internal`.

### Access control and caller identity

| `Permission(...)` | Permitted callers |
| --- | --- |
| `caller.Self` | Core and the owning plugin only (default) |
| `caller.ID("plugin-id")` | The owning plugin and the named plugin; `@agent` means the current Agent |
| `caller.Any` | Any activated plugin |

Add callers with `Or` and restrict the originating user with `And`. Every `Or` branch must include a caller condition.

The provider handler inherits the originating user (`c.User()`), chat (`c.Session()`), and chat type (`c.ChatType()`, or `message.ChatUnspecified` without an inbound event). Use `c.Caller()` to read the calling plugin's ID:

```go title="access.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ResetIn struct {
	Scope string `json:"scope"`
}

type ResetOut struct {
	Cleared int `json:"cleared"`
}

var ResetCache = rpc.JSON[ResetIn, ResetOut]("/reset_cache")

func registerAdminRPC(p *sdk.Plugin) {
	p.RPC(ResetCache).
		Permission(caller.ID("alonabot-plugin-ops").Or(caller.ID("alonabot-plugin-dashboard")).And(permission.Admin)).
		Handle(func(c *sdk.RPCContext, in ResetIn) (ResetOut, error) {
			slog.Info("cache reset requested", "caller", c.Caller(), "user", c.User(), "scope", in.Scope)
			return ResetOut{Cleared: 12}, nil
		})
}
```

### Start a continuation from an RPC

When a unary RPC needs to return an acknowledgment immediately and finish work in the background, call `c.Continue(...)` before returning `nil`. The continuation retains the trusted user and default session, so replies, tool calls, and confirmation prompts work identically:

```go title="continue.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ReportRequest struct {
	Topic string `json:"topic"`
}

type ReportTicket struct {
	Accepted bool `json:"accepted"`
}

var GenerateReport = rpc.JSON[ReportRequest, ReportTicket]("/generate_report")

func registerAsyncReport(p *sdk.Plugin) {
	p.RPC(GenerateReport).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, in ReportRequest) (ReportTicket, error) {
			if err := c.Continue(func(next *sdk.ContinuationContext) error {
				return next.Reply("Report ready: " + in.Topic)
			}); err != nil {
				return ReportTicket{}, err
			}
			return ReportTicket{Accepted: true}, nil
		})
}
```

- Only unary RPCs support `c.Continue` (streaming RPCs or a second call return `errcode.FailedPrecondition`). Returning an error from the handler discards the scheduled continuation.
- Continuations have no incoming event (`next.Event()` is `nil`). If the RPC originated from a background task without an actor or default chat, `Reply` and user confirmations are unavailable. Coordinate which side sends the final reply to avoid duplicate messages.

### Streaming RPC and discovery {#streaming-rpc-and-discovery}

Declare incremental output with `rpc.StreamJSON[In, Delta, Out]` and register it via `p.RPCStream`. Each `emit` waits for caller acknowledgment before advancing the sequence; return its error to stop streaming:

```go title="stream.go"
package plugin

import (
	"fmt"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/caller"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

type ExportRequest struct {
	Format string `json:"format"`
}

type ExportProgress struct {
	Stage string `json:"stage"`
}

type ExportResult struct {
	Lines int `json:"lines"`
}

var ExportStream = rpc.StreamJSON[ExportRequest, ExportProgress, ExportResult]("alonabot-plugin-reports/export")

func registerExportProvider(p *sdk.Plugin) {
	p.RPCStream(ExportStream).Permission(caller.Any).
		Handle(func(c *sdk.RPCContext, req ExportRequest, emit func(ExportProgress) error) (ExportResult, error) {
			if err := emit(ExportProgress{Stage: "collecting"}); err != nil {
				return ExportResult{}, err
			}
			if err := emit(ExportProgress{Stage: "formatting"}); err != nil {
				return ExportResult{}, err
			}
			return ExportResult{Lines: 42}, nil
		})
}

func callExport(c *sdk.CommandContext) error {
	result, err := ExportStream.Call(c, ExportRequest{Format: "csv"}, func(delta ExportProgress) error {
		slog.Debug("export progress", "stage", delta.Stage)
		return nil
	})
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("Exported %d lines.", result.Lines))
}
```

Call `rpc.Discover(c, rpc.Filter{...})` to find services visible to the current plugin by input/output schema ID and version. Results are sorted by `Priority`, `PluginID`, and `RouteID` without waking suspended providers:

```go title="discover.go"
package plugin

import (
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/rpc"
)

func listVisibleRPCs(c *sdk.CommandContext) error {
	services, err := rpc.Discover(c, rpc.Filter{})
	if err != nil {
		return err
	}
	for _, svc := range services {
		slog.Debug("visible service", "target", svc.Target, "priority", svc.Priority)
	}
	return nil
}
```

## Broadcasts {#broadcasts}

Declare a `pubsub.Topic[T]` with `pubsub.New[T](name)` and share the declaration between publishers and subscribers.

### Declare and publish

Topic names follow `publisher_plugin_id/event_name`; a plugin may only publish under its own ID:

```go title="alonabot-plugin-todo/api/api.go"
package api

import "github.com/AlonaBot/AlonaBot/sdk/pubsub"

type ItemDone struct {
	User string `json:"user"`
	Text string `json:"text"`
}

var Done = pubsub.New[ItemDone]("alonabot-plugin-todo/done")
```

```go title="alonabot-plugin-todo/publish.go"
package plugin

import (
	"example.com/alonabot-plugin-todo/api"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func finishTodo(c *sdk.CommandContext, text string) error {
	if _, err := api.Done.Publish(c, api.ItemDone{User: c.User(), Text: text}); err != nil {
		return err
	}
	return c.Reply("Marked done: " + text)
}
```

### Subscribe

Subscribers run in registration order without a triggering chat session; use `c.SendTo` to send messages:

```go title="subscribe.go"
package plugin

import (
	"log/slog"

	"example.com/alonabot-plugin-todo/api"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerSubscriber(p *sdk.Plugin, notifySession string) {
	p.Subscribe(api.Done).Handle(func(c *sdk.SubscriptionContext, e api.ItemDone) error {
		slog.Info("item done", "user", e.User)
		_, err := c.SendTo(notifySession, message.Text(e.User+" finished: "+e.Text))
		return err
	})
}
```

Broadcast delivery is best-effort: events are dropped silently if a subscriber is stopped or overloaded. Use typed RPC whenever you need confirmation or a return value, and avoid slow work inside subscription callbacks.

## Multi-plugin tests

Register both provider and caller in the same `plugintest` harness:

```go title="collab_test.go"
package plugin_test

import (
	"testing"

	todo "example.com/alonabot-plugin-todo"
	weather "example.com/alonabot-plugin-weather"

	"github.com/AlonaBot/AlonaBot/plugintest"
)

func TestWeatherRPC(t *testing.T) {
	h := plugintest.New(t).Plugin(weather.New()).Plugin(todo.New()).Start()
	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/weather Tokyo").RequireReply(t, "Sunny in Tokyo")
}
```
