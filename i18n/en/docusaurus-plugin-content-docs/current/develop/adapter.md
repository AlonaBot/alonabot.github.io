---
title: Build an Adapter
description: Connect a new chat platform to AlonaBot.
---

An Adapter converts inbound platform messages into the unified format and sends Core's outbound messages to the platform.

This example uses a timer to demonstrate event delivery and sending. Replace it with platform message reception for a real integration.

## Create a project

Use the [CLI](../quick-start.md) to create the project outside any existing Go module.

```sh
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
```

The `alonabot-adapter-demo/` project contains:

| Path | Purpose |
| --- | --- |
| `adapter.go` | Adapter code |
| `plugin.yaml` | Component metadata |
| `adapter_config_schema.json` | Account configuration fields |
| `go.mod` | Go module and dependencies |

`--adapter-id demo` sets the platform ID. A user identity looks like `demo:alice`. A session SID starts with the account instance, as in `one:private:alice`.

## Adapter and Instance interfaces

Implement two interfaces from `sdk/adapter`:

```go
type Adapter[I Instance] interface {
	Registry() *Registry[I]
	Start(ctx context.Context, req StartRequest, core Core) (I, error)
}

type Instance interface {
	Account() Account
	Stop(ctx context.Context) error
}
```

Core calls `Start` once per configured account. `Registry` declares platform capabilities and binds handlers to the instance type.

`req.Config` is a read-only snapshot of this account’s fields declared in `adapter_config_schema.json`. Both Core and standalone bots supply it. Use [`Bind`](../reference/config-schema.md#bind) or an accessor such as `req.Config.String("name")`. `req.ConfigJSON` also includes undeclared keys. Neither representation is safe to log.

## Complete example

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

const adapterID = "demo"

type demo struct{}

// New is the project entry point.
func New() adapter.Adapter[*instance] { return demo{} }

// Registry registers the platform's inbound message capability.
func (demo) Registry() *adapter.Registry[*instance] {
	return adapter.NewRegistry[*instance](adapterID).WithCapabilities(
		message.Capability{Name: "message.created", Version: 1, Supported: true},
	)
}

func (demo) Start(ctx context.Context, req adapter.StartRequest, core adapter.Core) (*instance, error) {
	// 1. Read account configuration
	var config struct {
		Name string `json:"name"`
	}
	if err := req.Config.Bind(&config); err != nil {
		return nil, err
	}

	// 2. Receive messages. A real Adapter connects to the platform here.
	receive, cancel := context.WithCancel(context.Background())
	inst := &instance{id: req.InstanceID, name: config.Name, cancel: cancel, done: make(chan struct{})}
	go inst.receive(receive, core)
	return inst, nil
}

type instance struct {
	id, name string
	cancel   context.CancelFunc
	done     chan struct{}
	sequence atomic.Uint64
}

// receive simulates an incoming message every 10 seconds.
func (i *instance) receive(ctx context.Context, core adapter.Core) {
	defer close(i.done)
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		id := fmt.Sprint(i.sequence.Add(1))
		chain := message.Chain{message.Text("/hello")}
		accepted, err := core.Deliver(ctx, adapter.MessageCreated(message.Event{
			ID:                id,
			Source:            message.SourceAdapter,
			OccurredAt:        time.Now(),
			AdapterID:         adapterID,
			AdapterInstanceID: i.id,
			AccountID:         i.id,
			Session:           message.SID(i.id, message.ChatPrivate, "alice", ""),
			ChatType:          message.ChatPrivate,
			Actor:             &message.Actor{ExternalUserID: "alice", AdapterInstanceID: i.id},
			Message:           &message.PlatformMessage{PlatformMessageID: id, Chain: chain},
		}, message.CreatedPayload{PlatformMessageID: id, Chain: chain, ToMe: true}), nil)
		if err != nil {
			slog.Error("deliver failed", "error", err)
		} else if !accepted {
			slog.Warn("event dropped by Core", "event_id", id)
		}
	}
}

func (i *instance) Account() adapter.Account {
	return adapter.Account{ID: i.id, DisplayName: i.name}
}

// SendText logs one text send and returns its physical receipt.
func (i *instance) SendText(_ context.Context, to string, segment message.TextSegment) (*message.SendResult, *errcode.Error) {
	slog.Info("send", "to", to, "text", (message.Chain{segment}).Text())
	id := fmt.Sprint(i.sequence.Add(1))
	receipt := adapter.NewReceipt(to)
	receipt.Add(message.PartResult{
		SegmentIndexes:     []uint32{0},
		Status:             message.PartAccepted,
		PlatformMessageIDs: []string{id},
	})
	return receipt.Result(time.Now(), nil)
}

func (i *instance) Stop(context.Context) error {
	i.cancel()
	<-i.done
	return nil
}
```

Account configuration:

```json title="adapter_config_schema.json"
{
  "name": { "type": "string", "description": "Display name", "default": "Demo Bot" }
}
```

The format matches plugin [configuration schemas](../reference/config-schema.md).

## Run

Configure at least one account in `data/core_config.json` to start the Adapter:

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

Run alongside the [quick-start](../quick-start.md) plugin:

```sh
alonabot run . ../alonabot-plugin-hello
```

Every 10 seconds the log shows:

```text
private alice ← Hello AlonaBot
```

Call flow: Adapter delivers `/hello` → Core routes it to the plugin → plugin replies → Core calls the instance’s `SendText`.

To run the adapter on its own or register it with an in-process Core, see [Embedding and standalone operation](../tutorial/embedded.md).

## Debug third-party source

Obtain the source and use the project directory containing `plugin.yaml`. The CLI compiles and loads third-party development directories directly. Fill account fields according to that project's `adapter_config_schema.json` and documentation.

For example, develop a QQ Adapter in `./qq-adapter` alongside a plugin in `./my-plugin`:

```sh
alonabot run ./qq-adapter ./my-plugin --data-dir ./qq-source-data --log-level debug
```

After Core starts, add an account from another terminal in the same working directory. Replace the assumed `alonabot-adapter-qq` ID with the actual `id` from `plugin.yaml`:

```fish
set -gx ALONABOT_ADMIN_TOKEN 'token-from-this-core'
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

Saving either project recompiles and restarts that component. Use a separate data directory: duplicate component IDs or Adapter platform IDs between development and installed components cause startup to fail.

## Adapter methods

### Deliver messages: core.Deliver

Convert inbound messages to `message.Event` with these fields:

| Field | Meaning |
| --- | --- |
| `ID` | Event identifier, unique within the account |
| `Type` | Event type; `message.created` for a new message |
| `Session` | Construct with `message.SID(instanceID, chatType, sessionID, topicID)` |
| `ChatType` | `message.ChatPrivate`, `message.ChatGroup`, or `message.ChatChannel` |
| `Actor.ExternalUserID` | Sender's platform user ID |
| `Payload` | Event data; `ToMe` indicates a private message, mention, or reply to the bot |

Use platform-verified identity information. Core checks permissions against this user ID.

The last argument to `Deliver` is a cursor; see [Resume reception](#resume-reception).

### Send messages: SendText and SendChain

Implement standard interfaces such as `adapter.TextSender` and `adapter.ImageSender` for formats the platform can send. The SDK dispatches segments and aggregates physical receipts. For a platform that sends the whole chain itself, implement `adapter.ChainSender` and record each platform operation with `adapter.NewReceipt`. In `PartResults`, `SegmentIndexes` identifies the original zero-based segment positions. On partial failure, return completed operations together with the original error. A timeout may occur after the platform accepted the message, so automatic retries can duplicate it.

### Declare capabilities: Registry

The SDK derives standard send capabilities from the instance methods. Use `Registry.WithCapabilities` for additional platform capabilities such as inbound events. Unsupported formats are rejected before sending.

| Name | Meaning |
| --- | --- |
| `message.created`, `message.edited`, `message.deleted` | Reports these events |
| `member.joined`, `member.left` | Reports membership changes |
| `message.send` | Sends messages |
| `message.edit` | Edits messages; also implement `adapter.Editor` |
| `message.buttons`, `button.clicked` | Sends buttons and reports clicks |
| `message.album` | Groups images into an album |
| `message.reference` | Supports quoted replies |
| `message.markdown` | Supports formatted text |

Keep declarations aligned with implementation.

### Stop: Stop

Stop reception and wait for receiving goroutines before returning. All `core.Deliver` calls must finish before `Stop` returns.

## Platform history retrieval {#history-reader}

Instances that support [history pulls](../advanced/services.md#message-history) can implement `sdk/adapter.HistoryReader`:

```go
type HistoryReader interface {
    SupportsHistory(chatType message.ChatType) bool
    PullHistory(context.Context, history.PullRequest) (*history.Page, error)
}
```

Return `false` from `SupportsHistory` for unsupported chat types. In `PullHistory`, fetch one page using `Session`, `[Since, Until)`, and `Limit`. Return the platform continuation token in `NextToken` and read it from `Token` on the next call. Set `Coverage.Complete` only with explicit platform evidence. Return partial pages alongside errors.

## Resume reception

Platforms often number messages sequentially. Persist the last position as a cursor to resume after restarting:

```go
accepted, err := core.Deliver(ctx, event, []byte(strconv.FormatInt(updateID, 10)))
```

Read the saved position from `req.Cursor` at the next start.

Choose the cursor format yourself; Core stores it. Pass `nil` when unnecessary.

## Validate accounts at startup

Validate account settings in `Start`, for example by calling the platform identity endpoint with the token. Return errors immediately so owners see invalid credentials in management.

For a permanent runtime disconnection, such as a revoked token, call `core.ReportFailure`.

## Platform permissions

Define permissions such as `demo.group_owner` with `permission.Platform`, register them with `Registry.Permissions`, and include verified permissions in `Actor.Permissions`. Export the definitions from a shared package for plugin authors.

## Platform-specific events and segments

Declare extensions in a shared package with `event.Event[T](name, version)` and `message.ExtensionFormat[T](name, version)`. Register events with `Registry.Events`. Bind an extension to the instance sender with `Registry.Messages(adapter.Handle(definition, (*instance).SendExtension))`. The SDK derives the Schema from the payload type. Plugins can subscribe using `p.On(definition)` and send the segment with the extension definition’s `Segment(payload)`.

## Platform command menus

If the platform has command menus, declare the `commands.sync` capability and implement `adapter.CommandMenuController`:

- `CommandMenuConfig()` returns the account's `AutoSyncCommands` and `ClearCommandsOnDisable` settings.
- `SetCommandMenu`, `GetCommandMenu` and `DeleteCommandMenu` each handle the whole menu for one location (scope plus language).

The framework handles per-language splitting, ownership and automatic or manual mode; the Adapter only writes whole menus to the platform and returns platform errors in full. For plugin usage see [Platform command menus](../tutorial/commands.md#platform-command-menus).

## Platform callbacks

Implement `adapter.HTTPRegistrar` on the Adapter value and import `sdk/web`. The SDK calls `RegisterHTTP` once per Session and freezes the registry when it returns.

```go
func (demo) RegisterHTTP(routes web.Registrar) {
	routes.HTTP(http.MethodPost, "/webhook").Auth(web.AuthPlatformToken).Handle(http.HandlerFunc(handleWebhook))
}
```

The route is `<base_url>/plugins/<component-ID>/webhook`. The public `web.AuthPlatformToken` mode leaves platform credential validation to `handleWebhook`. Use `web.AuthStatic` for public GET and HEAD assets. Omitting `Auth` requires a Core management session.

## Testing

Use `net/http/httptest` to simulate platform APIs. Connect the Adapter to it to test disconnections, timeouts, and error responses.

Use `plugintest.New(t).Plugin(p).Adapter("demo", definitions...).Start()` to test a plugin with your platform identifier and permission declarations.

## Publish

Follow [Packaging and publishing](../advanced/publish.md). Prefix the component ID with `alonabot-adapter-`.

## Account configuration pages

Provide QR sign-in, authorization, or token validation through an Adapter account page. WebUI opens it when adding or editing an account. Add the route in the same `RegisterHTTP` method:

```go
routes.HTTP(http.MethodGet, "/account/").PageTitle("Connect account").PagePurpose(web.PageInstanceConfig).Handle(http.HandlerFunc(serveAccountPage))
```

WebUI injects the shared scripts. `AlonaBot.getConfigContext()` returns creation or editing mode, account ID, and current configuration. Submit a patch with `AlonaBot.completeConfig({patch})`.

- Each Adapter has at most one account configuration page; `PageTitle` is required and `Auth` stays zero (login required).
- `getConfigContext()` returns `mode` (`create` or `edit`), `instance_id`, the current form configuration (secrets masked) and the instance configuration Schema. In `create` mode `instance_id` is only a draft name, so never persist data under it; login tasks use a random ID the Adapter generates.
- `completeConfig({patch})` merges into the form per RFC 7396 and the user still saves the dialog: omitted fields keep their values and `null` deletes a field. Write plaintext for new or replaced secrets; omit a secret to keep it.
- Outside the account configuration dialog, both calls reject with `FAILED_PRECONDITION`.
- Credentials that need refreshing at run time are stored by the Adapter in its own storage keyed by account ID; the configuration holds only the account identity. Poll login status about every two seconds.

For QR login, call the API injected by WebUI with the platform's login text:

```js
AlonaBot.renderQRCode(document.getElementById("login-code"), loginURL, { size: 256 });
```

It replaces the container content with a themed QR code SVG.

## Live debugging

```fish
alonabot adapter instance list
alonabot adapter actions main
```

Query account operations and input schemas, then use `alonabot adapter call main <operation> --params '{}'` for account operations or `alonabot adapter call <operation> --to <SID> --params '{}'` for chat operations. Go tools can access the same management API through `sdk/debug`.

## Declare message formats

The registry derives standard formats from the instance’s sender interfaces. Use `Registry.Support` to add source and length policies, `Registry.WithCombinations` to declare composition rules, and `Registry.WithCheck((*instance).CheckMessage)` to bind preflight. Declare extension purposes alongside their schemas. Unknown support is reported as `unknown`.

Preflight reads only the message and Core-authorized metadata. Keep media reads, platform requests, button signing, and lease creation in the actual send path. Return `SupportUnknown` when the deciding metadata is unavailable, and enforce the same rules during sending.

Incoming references may include `ReferenceSegment.Snapshot`; its source must belong to the same target. Preserve the original content and timestamp for plugin consumers.
