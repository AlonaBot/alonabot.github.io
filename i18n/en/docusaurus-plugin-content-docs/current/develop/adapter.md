---
title: Build an Adapter
description: Connect a new chat platform to AlonaBot.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

An Adapter converts inbound platform messages into the unified format and sends Core's outbound messages to the platform.

This page covers project scaffolding, instance lifecycle, inbound events, resume cursors, and startup validation. See [Next steps](#next-steps) for outbound delivery, platform extensions, HTTP pages, and testing.

## Create a project

Use Go 1.27.1 or later. Use the same component protocol 3 release for the CLI, adapter, and test plugin (`v0.6.0` below; replace `v0.6.0` with the matching commit hash when tracking an untagged commit). Start outside any Go module:

```sh
go install github.com/AlonaBot/AlonaBot/cmd/alonabot@v0.6.0
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
go get github.com/AlonaBot/AlonaBot@v0.6.0
go mod tidy
```

| Path | Purpose |
| --- | --- |
| `adapter.go` | Adapter code |
| `plugin.yaml` | Component metadata |
| `adapter_config_schema.json` | Account configuration fields |
| `go.mod` | Go module and dependencies |

`--adapter-id demo` sets the platform ID. A user identity looks like `demo:alice`. A conversation SID starts with the instance name, as in `one:private:alice`.

## Adapter and Instance interfaces

Declare the platform and account startup function with `adapter.New(namespace, Start)`. The SDK infers the instance type from `Start`. An instance only needs two methods:

```go
type Instance interface {
	Account() adapter.Account
	Stop(context.Context) error
}
```

Use `Use` to combine registration functions that take `*adapter.Registry[*instance]`. Registrations freeze when a Wire Session starts. Core calls `Start(ctx *adapter.Context)` separately for each instance: `ctx` is scoped to startup timeouts, so background receivers should use their own context, cancelled and waited on in `Stop`.

| `adapter.Context` member | Purpose |
| --- | --- |
| `ctx.Config()` | Declared fields from `adapter_config_schema.json`; supports `Bind(&cfg)` ([struct binding](../advanced/config.md#bind)) |
| `ctx.ConfigJSON` | Raw account config including undeclared keys; never log either value (may contain credentials) |
| `ctx.InstanceID` | Configured instance name used in SIDs and per-instance file names |
| `ctx.Cursor` | Saved receive cursor bytes from the last committed update (empty on first start) |
| `ctx.DataDir` | Component data directory shared across instances; namespace files by `InstanceID` |
| `ctx.Core` | Host services for event delivery, cursor persistence, failure reporting, and authorized media reads |

## Complete example

This minimal example simulates inbound messages on a timer and implements `SendText` for replies:

```go title="adapter.go"
package component

import (
	"context"
	"fmt"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

const Demo = adapter.Namespace("demo")

func New() adapter.Adapter[*instance] {
	return adapter.New(Demo, Start)
}

func Start(ctx *adapter.Context) (*instance, error) {
	var cfg struct {
		Name string `json:"name"`
	}
	if err := ctx.Config().Bind(&cfg); err != nil {
		return nil, err
	}

	receive, cancel := context.WithCancel(context.Background())
	i := &instance{id: ctx.InstanceID, name: cfg.Name, cancel: cancel, done: make(chan struct{})}
	go i.receive(receive, ctx)
	return i, nil
}

type instance struct {
	id, name string
	cancel   context.CancelFunc
	done     chan struct{}
	sequence atomic.Uint64
}

func (i *instance) receive(ctx context.Context, account *adapter.Context) {
	defer close(i.done)
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			id := fmt.Sprint(i.sequence.Add(1))
			chat := account.Chat("alice", message.ChatPrivate).Actor("alice", "Alice").At(now)
			incoming := adapter.MessageCreated(chat.Base(), message.CreatedPayload{
				PlatformMessageID: id,
				Chain:             message.Chain{message.Text("/hello")},
				ToMe:              true,
			})
			accepted, err := account.Emit(ctx, incoming)
			if err != nil {
				slog.Error("deliver failed", "error", err)
			} else if !accepted {
				slog.Warn("event dropped by Core", "platform_message_id", id)
			}
		}
	}
}

func (i *instance) Account() adapter.Account {
	return adapter.Account{ID: i.id, DisplayName: i.name}
}

func (i *instance) SendText(_ context.Context, to string, segment message.TextSegment) (*message.SendResult, *errcode.Error) {
	slog.Info("send", "to", to, "text", segment.Text)
	return adapter.Accepted(fmt.Sprint(i.sequence.Add(1))), nil
}

func (i *instance) Stop(ctx context.Context) error {
	i.cancel()
	select {
	case <-i.done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
```

Account settings use the same format as plugin [configuration schemas](../reference/config-schema.md):

```json title="adapter_config_schema.json"
{
  "name": { "type": "string", "description": "Display name", "default": "Demo Bot" }
}
```

## Run

Configure at least one instance in `data/core_config.json` to start the Adapter:

```json title="data/core_config.json"
{
  "adapters": {
    "demo": {
      "package": "alonabot-adapter-demo",
      "instances": { "one": {} }
    }
  }
}
```

Prepare the [quick-start](../quick-start.md) `/hello` plugin in a sibling directory (skip `init` if it already exists), pin the same SDK version, and run both together:

```sh
alonabot init ../alonabot-plugin-hello
go -C ../alonabot-plugin-hello get github.com/AlonaBot/AlonaBot@v0.6.0
go -C ../alonabot-plugin-hello mod tidy
alonabot run . ../alonabot-plugin-hello
```

Every 10 seconds the log prints `private alice ← Hello AlonaBot`. Call flow: Adapter delivers `/hello` → Core routes it to the plugin → plugin replies → Core invokes `SendText`.

For a standalone adapter process connected to Core, call `adapter.Run(demo.New())` or `adapter.New(Demo, Start).Run()`. For a host-owned Standalone Bot or in-process Core, see [Embedding and standalone operation](../tutorial/embedded.md).

## Debug third-party source

Develop a third-party Adapter directly from its project directory containing `plugin.yaml`, alongside your plugin, without registering it in Core's official catalog:

```sh
alonabot run ./qq-adapter ./my-plugin --data-dir ./qq-source-data --log-level debug
```

After Core starts, add an instance from another terminal (replace `alonabot-adapter-qq` with the actual `id` from `plugin.yaml`):

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
export ALONABOT_ADMIN_TOKEN="token-from-this-core"
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
$env:ALONABOT_ADMIN_TOKEN = "token-from-this-core"
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

</TabItem>
</Tabs>

Saving either project recompiles and restarts that component. Use a separate data directory: duplicate component IDs or Adapter platform IDs between development and installed components fail startup.

## Report events and stop

### Report events: Emit and EmitBatch

Build `message.Event` values using `account.Chat(chatID, chatType).Actor(userID, displayName).At(ts)` and helpers such as `adapter.MessageCreated`. The SDK populates platform, account, instance, and actor-instance identity; never infer identity or permissions from message text.

| Method | When to use | Cursor behavior |
| --- | --- | --- |
| `Emit(ctx, ev, opts...)` | Single event | Optional `adapter.Cursor(next)`; omit to keep stored cursor |
| `EmitBatch(ctx, events, opts...)` | Multiple ordered events from one platform update | Commits conversation, menu state, and cursor in one transaction |
| `SaveCursor(ctx, next)` | Advance or clear cursor with no events | Pass `nil` or empty slice to clear |

### Stop

`Stop` must stop reception and wait for all receiving goroutines to exit before returning. After `Stop` returns, `Emit`, `EmitBatch`, and `SaveCursor` fail with `errcode.FailedPrecondition`.

## Resume reception

Read the saved position from `ctx.Cursor` at startup, commit updates with `EmitBatch` + `adapter.Cursor(next)`, persist event-less updates with `SaveCursor`, and clear explicitly with `adapter.Cursor(nil)`:

```go
package component

import (
	"context"
	"strconv"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func loadOffset(raw []byte) int64 {
	if len(raw) == 0 {
		return 0
	}
	offset, err := strconv.ParseInt(string(raw), 10, 64)
	if err != nil {
		return 0
	}
	return offset
}

func deliverUpdate(ctx context.Context, core adapter.Core, updateID int64, events []*message.Event) error {
	next := []byte(strconv.FormatInt(updateID, 10))
	if len(events) == 0 {
		// Persist cursor when the update carries no events.
		return core.SaveCursor(ctx, next)
	}
	admissions, err := core.EmitBatch(ctx, events, adapter.Cursor(next))
	if err != nil {
		return err
	}
	for i, admitted := range admissions {
		if !admitted {
			// Core already committed the cursor; do not replay the batch.
			_ = i
		}
	}
	return nil
}

func resetCursor(ctx context.Context, core adapter.Core, events []*message.Event) error {
	// Omitting Cursor preserves the stored value; adapter.Cursor(nil) clears it.
	_, err := core.EmitBatch(ctx, events, adapter.Cursor(nil))
	return err
}
```

Core validates the entire batch, then commits conversation state and the cursor in one transaction. `admissions` matches input order; a `false` entry did not enter the queue, but the cursor is committed, so never replay the batch. A Standalone Bot saves the cursor only after all callbacks succeed.

## Validate accounts at startup

Validate credentials in `Start` using the startup `ctx` (for example by calling the platform identity endpoint) and return errors immediately so owners see the cause in WebUI or CLI. Return `errcode.Unavailable` when the platform cannot be reached: the account shows **Reconnecting** and Core calls `Start` again until the platform is back. Any other error marks the account as **Failed** and is not retried.

For an unrecoverable runtime failure (such as a revoked token), call `core.ReportFailure`:

```go
package component

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

type accountConfig struct {
	APIBase string `json:"api_base"`
	Token   string `json:"token"`
}

func verifyCredentials(ctx *adapter.Context, cfg accountConfig) (adapter.Account, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, cfg.APIBase+"/me", nil)
	if err != nil {
		return adapter.Account{}, err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.Token)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return adapter.Account{}, errcode.Unavailable.New("platform is unreachable")
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized {
		return adapter.Account{}, errcode.Unauthenticated.New("platform rejected account token")
	}
	if resp.StatusCode != http.StatusOK {
		return adapter.Account{}, errcode.Unavailable.New("platform /me returned " + resp.Status)
	}

	var me struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&me); err != nil {
		return adapter.Account{}, err
	}
	return adapter.Account{ID: me.ID, DisplayName: me.Name}, nil
}

func handleTokenRevoked(ctx context.Context, core adapter.Core) error {
	// ReportFailure closes event and cursor writes before reporting the fatal error.
	return core.ReportFailure(ctx, errcode.Unauthenticated.New("platform token was revoked"))
}
```

## Report lost and restored connections

While the platform is unreachable and the adapter is reconnecting, call `core.ReportConnection` with the reason. Pass `nil` once the connection is back. The account shows **Reconnecting** with that reason, and can still be stopped or send messages:

```go
package component

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func reportReceive(ctx context.Context, core adapter.Core, receiveErr error) error {
	if receiveErr != nil {
		// Administrators see this message, so leave out credentials.
		return core.ReportConnection(ctx, errcode.Unavailable.New("platform connection lost"))
	}
	return core.ReportConnection(ctx, nil)
}
```

- Report every failed attempt to keep the reason current. Passing `nil` again while connected sends no request.
- A reason reported before `Start` returns takes effect with the account. Use this when the platform connects to the adapter.
- An adapter that never calls this method always shows as online. Call `core.ReportFailure` when it gives up reconnecting.

## Next steps

| Guide | Topics |
| --- | --- |
| [Outbound delivery, formats, and command menus](./adapter-messaging.md) | `ChainSender`, `SendPlanner`, media reading, format policies, preflight, history pulls, command menus |
| [Platform permissions, events, segments, and actions](./adapter-extensions.md) | Platform permissions, custom events, segment codecs, typed actions, capability discovery |
| [Callbacks, account pages, testing, and publishing](./adapter-http.md) | Webhooks, WebUI account config page, `httptest` & `plugintest`, `sdk/debug`, publishing |
| [Plugin conventions](./rules.md) | Memory, logging, naming, and pre-publish checks |
