---
title: 平台权限、事件、片段与动作
description: 为聊天平台声明专属权限、扩展事件、自定义消息片段和类型化动作。
---

当平台提供统一模型之外的角色、事件、消息片段或平台 API 时，把共享定义放在独立公开包中供插件导入，Adapter 在 `Registry` 中绑定实现。

## 平台特有的权限

在共享包用 `permission.Platform` 声明平台权限及隐含关系；Adapter 通过 `Registry.Permissions` 登记，并在构造入站事件时把平台验证过的权限填入 `Actor.Permissions`：

```go
package component

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

// 放在公开共享包中，供 Adapter 注册与插件路由共用。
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

## 平台特有的事件和消息片段

### 平台事件

用 `event.Chat[T](name, version)` 声明带会话 SID 的事件，用 `event.Account[T](name, version)` 声明无会话的账号事件。Adapter 通过 `Registry.Events` 登记，用同一定义的 `New` 构造事件后交给 `Emit` 或 `EmitBatch`；插件用 `p.On` 或 `p.OnAccount` 订阅：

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

	// 账号事件必须保持 Session 为空。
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

### 自定义消息片段与原生编解码

在共享包用 `format.Define[T](ns)` 声明扩展片段，导出定义 `FaceDef` 与构造函数 `Face`。按发送模式选择注册方式：

| 方式 | 用途 |
| --- | --- |
| `FaceDef.Handle((*instance).SendFace)` | 独立单段发送（仅出站） |
| `FaceDef.Directions(true, true)` | 现有 `ChainSender` / `SendPlanner` 声明收发方向 |
| `FaceDef.Encode(enc).DecodeFrom("face", dec)` | 共享给 `Registry.Messages` 与 `format.Codec`；仅 `DecodeFrom` 时为只收不发 |

使用 `format.NewCodec` 提供平台原生判别键。每项输入可映射为零、一或多个结果，SDK 保留输入下标。未登记的原生类型默认报错，可通过 `OnUnknown` 显式转换或保留原文（原文片段仍须在 `Registry.Messages` 声明方向）；嵌套的媒体、引用与按钮继续由 Core 校验和授权：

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

// 单段发送注册：r.Messages(FaceDef.Handle((*segmentInstance).SendFace))
// 整链收发声明：r.Messages(FaceDef.Directions(true, true))
// 结合原生编解码器注册：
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

## 声明和发现平台动作

### 声明与注册

用 `action.Chat[P, R](ns)` 声明会话动作，用 `action.Account[P, R](ns)` 声明账号动作。默认局部名称取参数类型的 snake_case（保留 `Params` 等后缀），复用参数类型或需稳定名称时显式写 `.Name(...)`；`.Version(2)` 声明新版本且不自动降级。会话动作可通过 `.ChatTypes(message.ChatPrivate, message.ChatGroup, ...)` 声明支持的会话类型（未声明时表示不限制，以兼容旧适配器）。

用 `.Effect(...)` 标明动作是否改动内容。只有 `action.ReadOnly` 的动作默认允许 Agent 执行；写入、破坏性和未标注的动作默认禁用，由管理员按需启用。

用 `.Permission(...)` 声明哪些用户能让 Agent 执行该动作，例如 `.Permission(permission.ChatAdmin.Or(permission.Admin))`。缺省时不限制用户。`permission.ChatAdmin` 等平台权限只在触发消息所在的会话内有效；账号动作不属于某个会话，要限制用户时使用 `permission.Admin`。管理员可以进一步收紧，但不能放宽。默认策略和权限只约束 Agent，插件直接调用不受影响。

常规处理函数通过 `.Handle(...)` 绑定；平台在报错时仍可能返回部分数据时，改用 `.HandleResult(...)` 返回 `*action.Result[R]`：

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
	// 登记 demo.inspect_chat v1；Inspect 供插件类型化调用。
	InspectDef, Inspect = action.Chat[InspectChat, ChatDetails](DemoNS).
				Name("inspect_chat").
				Description("Read the current chat ID and optional account name").
				Example(InspectChat{IncludeName: true}).
				Effect(action.ReadOnly).
				ChatTypes(message.ChatPrivate, message.ChatGroup).
				Export()

	// 账号级动作不接收会话目标。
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
	// 由 Core 核对 SID，不从参数里重复取群号。
	result := ChatDetails{ChatID: to.ChatID}
	if p.IncludeName {
		result.Name = i.name
	}
	return result, nil
}

func (i *actionInstance) getMe(_ context.Context, _ Empty) (BotProfile, error) {
	return BotProfile{ID: i.id, Name: i.name}, nil
}

// 平台报错时若仍携带部分响应，改用 InspectDef.HandleResult((*actionInstance).inspectPartial) 注册。
func (i *actionInstance) inspectPartial(_ context.Context, to adapter.ChatTarget, _ InspectChat) (*action.Result[ChatDetails], error) {
	raw, _ := json.Marshal(ChatDetails{ChatID: to.ChatID})
	return &action.Result[ChatDetails]{Raw: raw}, errcode.Unavailable.New("account name temporarily unavailable")
}
```

### 插件调用与能力发现

在插件回调中，直接传 `c` 调用当前会话动作，切换目标会话时改传 `DemoNS.Client(c).To(sid)`（保持调用者原有权限）。需要区分空响应与零值，或在出错时读取部分结果时，使用 `InspectDef.CallRaw`：

```go
package component

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func callPlatformActions(c *sdk.CommandContext, otherSID string) error {
	// 1. 查询当前会话。
	here, err := Inspect(c, InspectChat{IncludeName: true})
	if err != nil {
		return err
	}

	// 2. 切换目标会话，不改变调用者权限。
	other, err := Inspect(DemoNS.Client(c).To(otherSID), InspectChat{IncludeName: false})
	if err != nil {
		return err
	}

	// 3. 保留原始 JSON 与部分结果。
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
	client, err := c.Adapter() // 也可使用 c.AdapterFor(sid) 或 c.AdapterFor(instanceID)。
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

| 发现方法 | 返回内容 |
| --- | --- |
| `catalog.Actions()` | 当前实例已授权的平台动作（按名称与版本查找） |
| `catalog.Messages()` | 标准与扩展消息格式（扩展格式区分 `Inbound`、`Outbound`） |
| `catalog.Events()` | 平台声明的扩展事件 |
| `catalog.Permissions()` | 平台声明的权限及隐含关系 |
| `catalog.Combinations()` | 组合发送限制规则 |

可用性为 `unknown` 不代表已获授权；实际执行时 Core 仍会核对账号、目标、权限、会话类型和最新 Agent 策略。实例重启后须重新获取客户端并发现。

Core 在发现与执行两端同步实施动作可见性隔离：

- **会话类型约束**：若会话动作声明了 `ChatTypes(...)` 且不包含目标会话类型（`private` / `group` / `channel`），`Discover` 会将该动作标记为 `unsupported`（并对 Agent 隐藏），直接执行也会被拒绝。
- **Agent 在途单实例锁定**：由入站聊天事件触发的 Agent 调用中，Core 将可发现和可执行的平台动作严格锁定到触发该事件的原始 `AdapterInstanceID`；跨平台或跨账号强行调用都会被拒绝。无父事件的定时任务或后台任务按显式指定的目标实例执行策略检查。
