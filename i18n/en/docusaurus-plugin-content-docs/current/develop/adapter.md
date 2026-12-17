---
title: Build an Adapter
description: Connect a new chat platform to AlonaBot.
---

An Adapter converts inbound platform messages into the unified format and sends Core's outbound messages to the platform.

This example uses a timer to demonstrate event delivery and sending. Replace it with platform message reception for a real integration.

## Create a project

Use Go 1.27.1 or later. Set `CORE_REV` to a Core tag or commit that supports component protocol 3. Use the same revision for the CLI, adapter and test plugin. Development builds of the CLI do not pin the SDK in new projects, so the example sets the version explicitly. Start outside any Go module:

```sh
go install "github.com/AlonaBot/AlonaBot/cmd/alonabot@${CORE_REV}"
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
go get "github.com/AlonaBot/AlonaBot@${CORE_REV}"
go mod tidy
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

Declare the platform and account startup function with `adapter.New(namespace, Start)`. The SDK infers the instance type from `Start`. An instance only needs these methods:

```go
type Instance interface {
    Account() adapter.Account
    Stop(context.Context) error
}
```

Use `Use` to combine ordinary registration functions that take a `*adapter.Registry[*Instance]`. Registrations freeze at startup. Core calls `Start(ctx *adapter.Context)` separately for each account. Use that context for time-limited startup requests; give background receiving its own context, cancel it in `Stop`, and wait for receiving to finish.

`ctx.Config()` exposes only fields declared in `adapter_config_schema.json`. Managed and standalone accounts can read values directly or [bind a struct](../reference/config-schema.md#bind) with `ctx.Config().Bind(&cfg)`. `ctx.ConfigJSON` also contains undeclared keys. Never log either value: both can include credentials. `ctx.InstanceID` and `ctx.Cursor` carry the instance identity and saved receive position. `ctx.DataDir` is the component data directory (separate files by instance ID), and `ctx.Core` provides services for events, cursors, and authorized media.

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

const Demo = adapter.Namespace("demo")

func New() adapter.Adapter[*instance] {
    return adapter.New(Demo, Start).Use(registerEvents)
}

func registerEvents(r *adapter.Registry[*instance]) {
    r.WithCapabilities(message.Capability{Name: "message.created", Version: 1, Supported: true})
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
                Chain: message.Chain{message.Text("/hello")},
                ToMe: true,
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

Use the [quick-start](../quick-start.md) `/hello` plugin in a sibling directory. Skip `init` if it already exists. Pin the same SDK before running both components:

```sh
alonabot init ../alonabot-plugin-hello
(cd ../alonabot-plugin-hello && go get "github.com/AlonaBot/AlonaBot@${CORE_REV}" && go mod tidy)
alonabot run . ../alonabot-plugin-hello
```

Every 10 seconds the log shows:

```text
private alice ← Hello AlonaBot
```

Call flow: Adapter delivers `/hello` → Core routes it to the plugin → plugin replies → Core calls the instance’s `SendText`.

For a standalone adapter process connected to Core, call `adapter.Run(demo.New())`, or compose `adapter.New(Demo, Start).Use(registerEvents).Run()` directly. For a host-owned bot or in-process Core, see [Embedding and standalone operation](../tutorial/embedded.md).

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

### Report events: Emit and EmitBatch

Build a `message.Event` from the platform update. The example builds a chat, sender, and timestamp with `ctx.Chat(...).Actor(...).At(...)`, then uses `adapter.MessageCreated` to set the platform message ID, content, and `ToMe`. The SDK fills the platform, account, instance, and actor-instance identity. Do not infer identity or permissions from message text. You can also fill the event struct directly using `message.SID(instance, chatType, chatID, topicID)` and the platform payload.

Use `Emit` for one event and `EmitBatch` for multiple events from the same platform update, with an optional cursor. See [Resume reception](#resume-reception).

### Send messages: segment, chain, or plan

An instance can implement individual senders such as `TextSender`. For whole chains, implement `ChainSender` and record physical operations with `NewReceipt`. When a logical send needs several requests, implement `SendPlanner` and return ordered `SendOperation` values with zero-based input indexes and execution callbacks. Whole-chain senders and planners declare standard formats with `Registry.Support`, without implementing individual senders.

The SDK tries a plan first, then whole-chain sending, then individual segments. A message only takes one path; failure never triggers a fallback. Group operations before sending and read or upload media only when its operation executes. Use `OpenMedia`, `ReadMedia`, or `MediaURL` with that operation's context. On failure or cancellation, the receipt retains accepted messages and the error, and marks remaining operations as not attempted. Use `adapter.Accepted()` for a confirmed submission without a message ID, not an unknown outcome.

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

Stop reception and wait for receiving goroutines before returning. All `Emit / EmitBatch` calls must finish before `Stop` returns.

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
next := []byte(strconv.FormatInt(updateID, 10))
admissions, err := core.EmitBatch(ctx, events, adapter.Cursor(next))
```

Submit multiple events from the same platform update together, in order. Use Emit for one event or SaveCursor for a cursor without events. Omit Cursor to keep the stored value; adapter.Cursor(nil) explicitly clears it. Read the saved position from the instance context's Cursor at startup.

Core validates the whole batch, then commits its conversation, menu membership, and cursor changes in a single transaction. Admissions correspond to the input order. A false entry did not reach the queue, but the cursor already committed. Do not replay the batch. A process exit after commit and before queue processing can still lose events. A standalone Bot saves the cursor only after all callbacks succeed.

## Validate accounts at startup

Validate account settings in `Start`, for example by calling the platform identity endpoint with the token. Return errors immediately so owners see invalid credentials in management.

For a permanent runtime disconnection, such as a revoked token, call `core.ReportFailure`.

## Platform permissions

Define permissions such as `demo.group_owner` with `permission.Platform`, register them with `Registry.Permissions`, and include verified permissions in `Actor.Permissions`. Export the definitions from a shared package for plugin authors.

## Platform-specific events and segments

Declare conversation events with `event.Chat[T](name, version)` or sessionless account events with `event.Account[T](name, version)` in a shared package. Register them with `Registry.Events`. Use the same definition's `New` method to make an event with a typed payload, then send it with `Emit` or `EmitBatch`. Plugins subscribe through `p.On` or `p.OnAccount`. The SDK derives the schema from the payload type.

Define an extension format in a shared package. Senders call `Face(payload)`; the adapter registers and decodes using `FaceDef`:

```go
var FaceDef, Face = message.Define[FacePayload](OneBot11).
    Name("face").
    Description("Send a native QQ emoji").
    Example(FacePayload{ID: "76"}).
    Export()
```

Use `r.Messages(FaceDef.Handle((*Instance).SendFace))` for a standalone sender. Existing whole-chain implementations declare both directions with `FaceDef.Directions(true, true)`. For native conversion, pass `FaceDef.Encode(encodeFace).DecodeFrom("face", decodeFace)` to both `Registry.Messages` and `codec.Register`. A format with only `DecodeFrom` can be received but not sent.

Pass a native segment discriminator to `message.NewCodec`. Each input can produce zero, one, or many outputs, retaining its original index. Unknown native types fail by default. A platform may explicitly convert or retain them with `OnUnknown`, but raw extension formats still need a direction declaration. Core validates and authorizes media, references, and buttons in nested payloads.

## Declare and discover an action

Extend the complete example with a chat query. Add `"github.com/AlonaBot/AlonaBot/sdk/action"` to its imports, then call `Use(registerEvents, registerActions)` in `New`. The demo returns the configured account name and the actual chat ID; no extra endpoint or client allowlist is required.

```go
type InspectChat struct {
    IncludeName bool `json:"include_name" description:"Include the configured account name"`
}

type ChatDetails struct {
    ChatID string `json:"chat_id"`
    Name string `json:"name,omitempty"`
}

// InspectDef registers demo.inspect_chat v1; Inspect is the typed call.
var InspectDef, Inspect = action.Chat[InspectChat, ChatDetails](Demo).
    Description("Read the current chat ID and optional account name").
    Example(InspectChat{IncludeName: true}).
    Effect(action.ReadOnly).
    Export()

func registerActions(r *adapter.Registry[*instance]) {
    r.Actions(InspectDef.Handle((*instance).inspect))
}

func (i *instance) inspect(_ context.Context, to adapter.ChatTarget, p InspectChat) (ChatDetails, error) {
    result := ChatDetails{ChatID: to.ChatID} // Core validates the SID; the caller does not supply a chat ID in the payload.
    if p.IncludeName {
        result.Name = i.name
    }
    return result, nil
}
```

The local name comes from the parameter type, including any suffix such as `Params`. Use `.Name("inspect_chat")` for shared or anonymous types or to preserve an existing identifier. `.Version(2)` declares a new version, not an automatic fallback. For account actions use `action.Account` and omit `adapter.ChatTarget` from the handler. Place shared definitions and payloads in a public package to keep the plugin independent of the platform connection.

In a command handler, `demo.Inspect(c, demo.InspectChat{IncludeName: true})` uses the current chat. For another SID use `demo.Demo.Client(c).To(sid)` instead of `c`. The caller retains its original permissions. When a platform can return partial data, register a `HandleResult` handler and use `InspectDef.CallRaw`. A non-nil result retains `Raw` and `Value` even alongside an error; no body is different from a decoded zero.

For an optional feature, ask the running instance rather than assuming every account implements it:

```go
func inspectAvailable(c *sdk.CommandContext) (bool, error) {
    client, err := c.Adapter() // Use c.AdapterFor(sid) or c.AdapterFor(instanceID) for another target.
    if err != nil {
        return false, err
    }
    catalog, err := client.Discover()
    if err != nil {
        return false, err
    }
    op, found := catalog.Action("demo.inspect_chat", 1)
    return found && op.Status == message.SupportSupported &&
        op.Availability != message.SupportUnsupported, nil
}
```

Import `sdk` and `sdk/message` from the Core module. `Actions()`, `Messages()`, `Events()`, and `Permissions()` list this instance’s authorized catalog. Match actions and formats by name **and version**. `Inbound` and `Outbound` distinguish extension directions; `Combinations()` describes send constraints. Unknown availability is not permission. Execution rechecks the account, target, permissions and current Agent policy. After an instance restart, obtain another client and discover again.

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
