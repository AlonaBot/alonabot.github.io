---
title: Advanced testing
description: Simulate platform responses, inspect Adapter calls, trim capabilities, test multiple accounts, capture background sends, control time, and connect to a running Core.
---

For standard test setups, see [Testing](../tutorial/testing.md). This page covers `plugintest` features for fine-grained platform and clock control.

## Simulate platform responses and capabilities

`Operations` customizes how the test Adapter responds to sends, edits, deletes, actions, forward reads, and command menus. `Capabilities` replaces the default test capabilities so you can exercise unsupported-feature fallbacks:

```go
package plugin

import (
	"context"
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func TestSimulatedBehaviorAndCapabilities(t *testing.T) {
	p := sdk.NewPlugin()
	p.Command("md").Handle(func(c *sdk.CommandContext) error {
		md := message.Markdown("**Hello**")
		_, err := c.Send(md)
		if errcode.Of(err) == errcode.Unsupported {
			return c.Reply(md.PlainText().Text)
		}
		return err
	})

	// Keep only message.send (omit message.markdown) to verify plain-text fallback.
	h := plugintest.New(t).Plugin(p).
		Capabilities("message.send").
		Operations(plugintest.Behavior{
			Send: func(ctx context.Context, call plugintest.Call) (*message.SendResult, *errcode.Error) {
				return call.SendResult, nil
			},
		}).Start()

	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/md").RequireReply(t, "Hello")
}
```

`call.SendResult` holds the default success receipt and may be modified to partial success, rejection, or unknown before returning. For multiple accounts, set `InstanceConfig.Behavior` per instance. Declared actions without a callback return `errcode.Unsupported`.

## Inspect Adapter calls

Calls produced by one injection appear in `result.Calls`. For all completed Adapter operations across the harness, call `h.Calls()` or wait until `n` calls finish with `h.WaitCalls(ctx, n)`:

```go
package plugin

import (
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
)

func TestInspectCalls(t *testing.T) {
	h := plugintest.New(t).Plugin(New()).Start()
	alice := plugintest.User{ID: "alice"}
	chat := plugintest.Private(alice.ID)

	result := h.Text(chat, alice, "/todo add buy milk")
	if len(result.Calls) == 0 {
		t.Fatal("expected at least one adapter call")
	}
	if got := result.Calls[0].Operation; got == "" {
		t.Fatalf("empty operation in call: %+v", result.Calls[0])
	}

	calls, err := h.WaitCalls(t.Context(), len(result.Calls))
	if err != nil {
		t.Fatal(err)
	}
	if len(h.Calls()) < len(calls) {
		t.Fatalf("unexpected call count: %d", len(h.Calls()))
	}
}
```

Each `plugintest.Call` carries `Operation`, `AdapterID`, `InstanceID`, `To`, `Chain`, `Params`, `SendResult`, and `Err`.

## Failures before the Handler runs

Argument parse errors and permission denials occur before a handler runs and are recorded in `result.Diagnostics` instead of `result.Outcomes`:

```go
result := h.Text(chat, alice, "/echo")
result.RequireReply(t, "Usage: /echo <text>")
d := result.Diagnostics[0]
if d.Phase != plugintest.PhaseArguments || errcode.Of(d.Err) != errcode.InvalidArgument {
	t.Fatalf("diagnostic = %+v", d)
}
```

`Phase` is `plugintest.PhaseArguments` or `plugintest.PhaseAdmission`.

## Images and files

Register a platform file fixture with `h.Fixture`, inject a message referencing it, and verify the actual bytes fetched by the Adapter in `result.Sends[i].Media` (`Data`, `MIME`, `Filename`):

```go
source := h.Fixture(plugintest.InstanceID, "pixel", plugintest.Media{Data: pngBytes, MIME: "image/png"})
result := h.Message(plugintest.Private(alice.ID), alice,
	message.Chain{message.Text("/copy"), message.File(source, "input.png")})
if len(result.Sends) != 1 || len(result.Sends[0].Media) != 1 {
	t.Fatalf("expected one media reply: %+v", result)
}
```

## Multiple accounts, platform admins, and parallel injection

`Instance` replaces the default test account, `AllowedInstances` restricts proactive sends, `AdminOn(platform, user)` grants Core Admin on a specific platform, and `h.Submit` injects messages concurrently:

```go
package plugin

import (
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func TestMultiInstanceAndAdminOn(t *testing.T) {
	p := sdk.NewPlugin()
	p.Command("ping").Handle(func(c *sdk.CommandContext) error { return c.Reply("pong") })
	p.Command("reload").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
		return c.Reply("reloaded")
	})

	h := plugintest.New(t).Plugin(p).
		Instance(plugintest.InstanceConfig{AdapterID: "first", InstanceID: "one", AccountID: "bot1"}).
		Instance(plugintest.InstanceConfig{AdapterID: "first", InstanceID: "two", AccountID: "bot2"}).
		DefaultInstance("first", "one").
		AllowedInstances(p, "one").
		AdminOn("first", "alice").Start()

	alice := plugintest.User{ID: "alice"}
	bob := plugintest.User{ID: "bob"}

	first := h.Submit(plugintest.Private("alice").OnInstance("one"), alice, message.Text("/reload"))
	second := h.Submit(plugintest.Private("bob").OnInstance("two"), bob, message.Text("/ping"))

	r1, err := first.Wait(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	r1.RequireReply(t, "reloaded")

	r2, err := second.Wait(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	r2.RequireReply(t, "pong")
}
```

## Background sends and controllable clock

Capture sends not tied to an injection (background goroutines, scheduled jobs) with `h.WaitBackgroundSends(ctx, n)` or drain them immediately with `h.TakeBackgroundSends()` (each record is returned once). Control time deterministically with `plugintest.NewClock`:

```go
package plugin

import (
	"testing"
	"time"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func TestClockAndBackgroundSends(t *testing.T) {
	p := sdk.NewPlugin()
	sid := message.SID(plugintest.InstanceID, message.ChatPrivate, "alice", "")
	p.Every("heartbeat", time.Minute).Handle(func(c *sdk.TaskContext) error {
		_, err := c.SendTo(sid, message.Text("tick"))
		return err
	})

	clock := plugintest.NewClock(time.Date(2040, 1, 1, 0, 0, 0, 0, time.UTC))
	t.Cleanup(clock.Close)
	h := plugintest.New(t).Plugin(p).WithClock(clock).Start()

	clock.Advance(time.Minute)
	records, err := h.WaitBackgroundSends(t.Context(), 1)
	if err != nil {
		t.Fatal(err)
	}
	if records[0].Text() != "tick" {
		t.Fatalf("got %q, want tick", records[0].Text())
	}
	if extra := h.TakeBackgroundSends(); len(extra) != 0 {
		t.Fatalf("unexpected extra sends: %d", len(extra))
	}
}
```

Fixed jobs, dynamic tasks, continuation timeouts, and `c.Wait` all use this clock; base absolute task timestamps on `clock.Now()`.

## Test a running Core {#test-a-running-core}

`plugintest.Connect` connects to a live Core and injects messages onto a real Adapter instance using the same result types as local tests:

```go
token, err := os.ReadFile("../data/admin_token")
if err != nil {
	t.Fatal(err)
}
client := &debug.Client{URL: "http://127.0.0.1:7650", Token: strings.TrimSpace(string(token))}
conn, err := plugintest.Connect(context.Background(), client,
	plugintest.InstanceConfig{AdapterID: "telegram", InstanceID: "main", AccountID: "123456"})
if err != nil {
	t.Fatal(err)
}
defer conn.Close()
result, err := conn.Text(t.Context(), plugintest.Private("987654"), plugintest.User{ID: "987654"}, "/ping")
if err != nil {
	t.Fatal(err)
}
result.RequireReply(t, "pong")
```

Injected messages pass through normal routing and permission checks, and replies are delivered to the real platform. `conn.Client` can also list and invoke platform actions.

### Use `sdk/debug` directly

When you do not need the `plugintest` harness, call `sdk/debug.Client` directly to list instances and operation schemas, invoke Adapter operations, or inject standard events:

```go
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/debug"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func main() {
	rawToken, err := os.ReadFile("./data/admin_token")
	if err != nil {
		log.Fatal(err)
	}
	client := &debug.Client{
		URL:   "http://127.0.0.1:7650",
		Token: strings.TrimSpace(string(rawToken)),
	}
	ctx := context.Background()

	// 1. List all Adapter instances (including stopped and failed instances).
	instances, err := client.Instances(ctx)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("instances: %s\n", instances)

	// 2. Inspect operation names, versions, and schemas on a running instance (empty name lists all).
	ops, err := client.Operations(ctx, "main", "sdk/message.send")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("matching operations: %d\n", len(ops))

	// 3. Invoke an operation: set To (chat SID) for chat operations or Instance for account operations.
	callResult, err := client.Invoke(ctx, debug.Call{
		Name:    "sdk/message.send",
		Version: 1,
		To:      "main:private:987654",
		Params:  json.RawMessage(`{"chain":{"segments":[{"text":{"text":"hello from debug"}}]}}`),
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("invoke trace: %s\n", callResult.TraceID)

	// 4. Inject a standard event to observe routing, permission checks, diagnostics, and replies.
	eventResult, err := client.Inject(ctx, &message.Event{
		Type:              "message.created",
		Source:            message.SourceAdapter,
		OccurredAt:        time.Now(),
		AdapterID:         "telegram",
		AdapterInstanceID: "main",
		AccountID:         "123456",
		Session:           message.SID("main", message.ChatPrivate, "987654", ""),
		ChatType:          message.ChatPrivate,
		Actor:             &message.Actor{ExternalUserID: "987654", AdapterInstanceID: "main"},
		Payload: &message.CreatedPayload{
			PlatformMessageID: "debug-1",
			Chain:             message.Chain{message.Text("/ping")},
			ToMe:              true,
		},
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("traces=%v replies=%d outcomes=%d diagnostics=%d\n",
		eventResult.TraceIDs, len(eventResult.Replies), len(eventResult.Outcomes), len(eventResult.Diagnostics))
}
```
