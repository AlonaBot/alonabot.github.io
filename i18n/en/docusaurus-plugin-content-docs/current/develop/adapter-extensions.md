---
title: Platform permissions, events, segments, and actions
description: Declare platform-specific permissions, custom events, message segment codecs, and typed actions.
---

Place shared platform definitions in a public package so plugins can import them without depending on the Adapter's connection code, then bind handlers on the Adapter's `Registry`.

## Platform permissions

Define platform roles with `permission.Platform`, register them with `Registry.Permissions`, and populate verified roles in `Actor.Permissions` on inbound events:

```go
package component

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

// Export from a shared package for both Adapter registration and plugin routes.
var GroupOwner = permission.Platform("demo.group_owner").
	Implies(permission.ChatAdmin).
	LabelKey("permission.group_owner")

func registerPermissions(r *adapter.Registry[*permInstance]) {
	r.Permissions(GroupOwner)
}

type permInstance struct{ adapter.Instance }

func buildOwnerMessage(account *adapter.Context, chatID, userID, name string, isOwner bool) *message.Event {
	base := account.Chat(chatID, message.ChatGroup).Actor(userID, name).At(time.Now()).Base()
	if isOwner {
		base.Actor.Permissions = append(base.Actor.Permissions, GroupOwner.Permission().Name())
	}
	return adapter.MessageCreated(base, message.CreatedPayload{
		PlatformMessageID: "1",
		Chain:             message.Chain{message.Text("/settings")},
	})
}

func requireOwnerInPlugin(p *sdk.Plugin) {
	p.Command("settings").Permission(GroupOwner.Permission()).Handle(func(c *sdk.CommandContext) error {
		return c.Reply("Group owner settings opened.")
	})
}
```

## Platform-specific events and segments

### Platform events

Declare conversation events with `event.Chat[T](name, version)` and sessionless account events with `event.Account[T](name, version)`. Register them with `Registry.Events`, construct events via `New`, and emit with `Emit` or `EmitBatch`. Plugins subscribe via `p.On` or `p.OnAccount`:

```go
package component

import (
	"context"
	"log/slog"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/event"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type MessagePinned struct {
	PlatformMessageID string `json:"platform_message_id"`
}

type QuotaWarning struct {
	Remaining int `json:"remaining"`
}

var (
	PinDef   = event.Chat[MessagePinned]("demo.message_pinned", 1)
	QuotaDef = event.Account[QuotaWarning]("demo.quota_warning", 1)
)

func registerEvents(r *adapter.Registry[*eventInstance]) {
	r.Events(PinDef, QuotaDef)
}

type eventInstance struct{ adapter.Instance }

func emitPlatformEvents(ctx context.Context, account *adapter.Context, chatID, msgID string) error {
	chatEv, err := PinDef.New(account.Chat(chatID, message.ChatGroup).At(time.Now()).Base(), MessagePinned{
		PlatformMessageID: msgID,
	})
	if err != nil {
		return err
	}
	if _, err := account.Emit(ctx, chatEv); err != nil {
		return err
	}

	// Account events must leave Session empty.
	acctEv, err := QuotaDef.New(message.Event{OccurredAt: time.Now()}, QuotaWarning{Remaining: 50})
	if err != nil {
		return err
	}
	_, err = account.Emit(ctx, acctEv)
	return err
}

func subscribePlatformEvents(p *sdk.Plugin) {
	p.On(PinDef).Handle(func(c *sdk.EventContext, e *MessagePinned) error {
		return c.Reply("Pinned message " + e.PlatformMessageID)
	})
	p.OnAccount(QuotaDef).Handle(func(c *sdk.AccountContext, e *QuotaWarning) error {
		slog.Warn("quota low", "instance", c.Instance(), "remaining", e.Remaining)
		return nil
	})
}
```

### Custom message segments and native codecs

Declare extension segments in a shared package with `format.Define[T](ns)`, exporting the definition (`FaceDef`) and segment constructor (`Face`). Choose the registration style that fits your sender:

| Style | Purpose |
| --- | --- |
| `FaceDef.Handle((*instance).SendFace)` | Standalone segment sender (outbound only) |
| `FaceDef.Directions(true, true)` | Whole-chain / planner direction declaration |
| `FaceDef.Encode(enc).DecodeFrom("face", dec)` | Shared registration for `Registry.Messages` and `format.Codec`; `DecodeFrom` alone is inbound-only |

Pass a native discriminator to `format.NewCodec`. Each input can map to zero, one, or many outputs while preserving input indexes. Unknown native types fail by default unless `OnUnknown` is set (retained raw formats still need a direction declaration in `Registry.Messages`). Core continues to validate and authorize nested media, references, and buttons:

```go
package component

import (
	"context"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/adapter/format"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

const DemoNS = adapter.Namespace("demo")

type FacePayload struct {
	ID string `json:"id"`
}

type RawPayload struct {
	Type string `json:"type"`
	Data string `json:"data"`
}

type NativePart struct {
	Type string
	Data string
}

var (
	FaceDef, Face = format.Define[FacePayload](DemoNS).
			Name("face").
			Description("Send a native platform emoji").
			Example(FacePayload{ID: "76"}).
			Export()

	RawDef, Raw = format.Define[RawPayload](DemoNS).
			Name("raw").
			Description("Preserve an unrecognized inbound segment").
			Export()
)

func encodeFace(p FacePayload) ([]NativePart, error) {
	return []NativePart{{Type: "face", Data: p.ID}}, nil
}

func decodeFace(n NativePart) ([]FacePayload, error) {
	return []FacePayload{{ID: n.Data}}, nil
}

type segmentInstance struct{ adapter.Instance }

func (*segmentInstance) SendFace(_ context.Context, _ string, p FacePayload) (*message.SendResult, *errcode.Error) {
	return adapter.Accepted("face-" + p.ID), nil
}

// Standalone sender: r.Messages(FaceDef.Handle((*segmentInstance).SendFace))
// Whole-chain directions: r.Messages(FaceDef.Directions(true, true))
// Codec-backed registration:
func buildCodecAndRegister(r *adapter.Registry[*segmentInstance]) (*format.Codec[NativePart], error) {
	faceBinding := FaceDef.Encode(encodeFace).DecodeFrom("face", decodeFace)
	r.Messages(faceBinding, RawDef.Directions(true, false))

	codec := format.NewCodec(func(n NativePart) string { return n.Type })
	if err := codec.Register(faceBinding); err != nil {
		return nil, err
	}
	codec.OnUnknown(func(n NativePart) (message.Chain, error) {
		return message.Chain{Raw(RawPayload{Type: n.Type, Data: n.Data})}, nil
	})
	codec.OnStandard(func(seg message.Segment) ([]NativePart, error) {
		if text, ok := seg.(message.TextSegment); ok {
			return []NativePart{{Type: "text", Data: text.Text}}, nil
		}
		return nil, errcode.Unsupported.New("unsupported standard segment")
	})
	return codec, nil
}
```

## Declare and discover an action

### Declare and register

Use `action.Chat[P, R](ns)` for conversation-scoped actions and `action.Account[P, R](ns)` for account-scoped actions. The default local name is the parameter struct's snake_case name (keeping suffixes like `Params`); set `.Name(...)` for stability or shared types, and `.Version(2)` for breaking changes (no automatic fallback). Conversation actions can declare supported chat types with `.ChatTypes(message.ChatPrivate, message.ChatGroup, ...)` (leaving it unset allows all chat types for backward compatibility).

Use `.Effect(...)` to state whether an action changes anything. Agent can run only `action.ReadOnly` actions by default. Write, destructive, and unlabeled actions stay disabled until an administrator enables them.

Use `.Permission(...)` to declare which users can have Agent run the action, for example `.Permission(permission.ChatAdmin.Or(permission.Admin))`. Without it, any user can. Platform permissions such as `permission.ChatAdmin` count only in the conversation where the message was sent. Account actions do not belong to a conversation, so use `permission.Admin` to restrict them. An administrator can restrict an action further but cannot loosen it. The default policy and permissions apply only to Agent; direct calls from plugins are unaffected.

Bind standard handlers with `.Handle(...)`. When the platform can return partial JSON alongside an error, bind with `.HandleResult(...)` and return `*action.Result[R]`:

```go
package component

import (
	"context"
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk/action"
	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type Empty struct{}

type InspectChat struct {
	IncludeName bool `json:"include_name" description:"Include the configured account name"`
}

type ChatDetails struct {
	ChatID string `json:"chat_id"`
	Name   string `json:"name,omitempty"`
}

type BotProfile struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

var (
	// Registers demo.inspect_chat v1; Inspect is the typed caller for plugins.
	InspectDef, Inspect = action.Chat[InspectChat, ChatDetails](DemoNS).
				Name("inspect_chat").
				Description("Read the current chat ID and optional account name").
				Example(InspectChat{IncludeName: true}).
				Effect(action.ReadOnly).
				ChatTypes(message.ChatPrivate, message.ChatGroup).
				Export()

	// Account-scoped actions take no adapter.ChatTarget.
	GetMeDef, GetMe = action.Account[Empty, BotProfile](DemoNS).
			Name("get_me").
			Description("Read the current account profile").
			Effect(action.ReadOnly).
			Export()
)

type actionInstance struct {
	adapter.Instance
	id, name string
}

func registerActions(r *adapter.Registry[*actionInstance]) {
	r.Actions(
		InspectDef.Handle((*actionInstance).inspect),
		GetMeDef.Handle((*actionInstance).getMe),
	)
}

func (i *actionInstance) inspect(_ context.Context, to adapter.ChatTarget, p InspectChat) (ChatDetails, error) {
	// Core validates the SID; do not accept chat IDs in parameters.
	result := ChatDetails{ChatID: to.ChatID}
	if p.IncludeName {
		result.Name = i.name
	}
	return result, nil
}

func (i *actionInstance) getMe(_ context.Context, _ Empty) (BotProfile, error) {
	return BotProfile{ID: i.id, Name: i.name}, nil
}

// Register via InspectDef.HandleResult((*actionInstance).inspectPartial) when errors may include partial JSON.
func (i *actionInstance) inspectPartial(_ context.Context, to adapter.ChatTarget, _ InspectChat) (*action.Result[ChatDetails], error) {
	raw, _ := json.Marshal(ChatDetails{ChatID: to.ChatID})
	return &action.Result[ChatDetails]{Raw: raw}, errcode.Unavailable.New("account name temporarily unavailable")
}
```

### Call and discover from a plugin

Pass `c` directly to target the current chat, or `DemoNS.Client(c).To(sid)` to target another SID while preserving caller permissions. Use `InspectDef.CallRaw` to distinguish an absent body from a decoded zero value or inspect partial responses on error:

```go
package component

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func callPlatformActions(c *sdk.CommandContext, otherSID string) error {
	// 1. Call against the current chat.
	here, err := Inspect(c, InspectChat{IncludeName: true})
	if err != nil {
		return err
	}

	// 2. Retarget another SID without changing caller permissions.
	other, err := Inspect(DemoNS.Client(c).To(otherSID), InspectChat{IncludeName: false})
	if err != nil {
		return err
	}

	// 3. Preserve raw JSON and partial values alongside errors.
	rawRes, callErr := InspectDef.CallRaw(c, InspectChat{IncludeName: true})
	if callErr != nil && rawRes != nil {
		return c.Reply(fmt.Sprintf("partial chat=%s raw=%s", rawRes.Value.ChatID, string(rawRes.Raw)))
	}
	if callErr != nil {
		return callErr
	}
	return c.Reply(fmt.Sprintf("here=%s other=%s", here.ChatID, other.ChatID))
}

func inspectAvailable(c *sdk.CommandContext) (bool, error) {
	client, err := c.Adapter() // Or c.AdapterFor(sid) / c.AdapterFor(instanceID).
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

| Discovery method | Returns |
| --- | --- |
| `catalog.Actions()` | Authorized actions on this instance (match by name and version) |
| `catalog.Messages()` | Standard and extension formats (`Inbound`/`Outbound` on extensions) |
| `catalog.Events()` | Platform extension events |
| `catalog.Permissions()` | Platform permission definitions and implications |
| `catalog.Combinations()` | Outbound composition rules |

Unknown availability does not grant permission; execution rechecks the instance, target, permissions, chat type, and current Agent policy. Obtain a new client and rediscover after an instance restarts.

Core enforces action visibility and execution isolation on both discovery and invocation:

- **Chat-type scope**: when a conversation action declares `ChatTypes(...)` that exclude the target chat type (`private` / `group` / `channel`), `Discover` marks its availability as `unsupported` (and hides it from Agent), and direct invocations are rejected.
- **In-flight Agent instance lock**: during an Agent turn triggered by an inbound chat event, Core locks action discovery and execution strictly to the originating `AdapterInstanceID`; cross-platform and cross-account calls are denied. Scheduled or background tasks without a parent chat event are evaluated against their explicit target's instance.
