---
title: 消息发送、格式声明与命令菜单
description: 实现整链发送、发送计划、格式策略、预检、历史补拉与平台命令菜单。
---

在[编写 Adapter](./adapter.md) 的单段 `SendText` 基础上，本页覆盖复杂消息投递、格式能力声明、历史补拉与命令菜单同步。

## 发送消息

实例可按平台能力选择发送接口。SDK 按固定优先级选择唯一路径，失败不会回退到其他模式：

| 优先级 | 接口 | 适用场景 |
| --- | --- | --- |
| 1 | `adapter.SendPlanner` | 一条逻辑消息需拆成多次平台请求（如相册、图文分离、延迟读取媒体） |
| 2 | `adapter.ChainSender` | 平台一次请求可接收整条消息链 |
| 3 | 单段 Sender（如 `TextSender`、`ImageSender`） | 仅按片段独立发送 |

### 整链发送：ChainSender 与 NewReceipt

实现 `ChainSender` 时，用 `adapter.NewReceipt(to)` 按执行顺序记录物理回执，每步的 `SegmentIndexes` 填写原消息链中的零基下标。平台确认接收但未返回消息 ID 时，使用 `adapter.Accepted()` 而非未知状态：

```go
package component

import (
	"context"
	"strings"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type chainInstance struct {
	post func(ctx context.Context, to, body string) (string, error)
}

func (i *chainInstance) SendChain(ctx context.Context, to string, chain message.Chain) (*message.SendResult, *errcode.Error) {
	var parts []string
	indexes := make([]uint32, 0, len(chain))
	for idx, seg := range chain {
		text, ok := seg.(message.TextSegment)
		if !ok {
			return adapter.Rejected(), errcode.Unsupported.New("only text segments are supported")
		}
		parts = append(parts, text.Text)
		indexes = append(indexes, uint32(idx))
	}

	msgID, err := i.post(ctx, to, strings.Join(parts, ""))
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.Errorf("send failed: %v", err)
	}

	receipt := adapter.NewReceipt(to)
	part := message.PartResult{
		Status:         message.PartAccepted,
		SegmentIndexes: indexes,
	}
	if msgID != "" {
		part.PlatformMessageIDs = []string{msgID}
	} else {
		part.MessageIDsUnavailable = true
	}
	receipt.Add(part)
	return receipt.Result(time.Now(), nil)
}
```

### 发送计划与媒体读取：SendPlanner

实现 `SendPlanner` 时，在 `SendPlan` 中只做分组与校验，把媒体读取和平台请求推迟到每步 `Execute` 回调内执行，并传入该回调的 `ctx`。前一步失败或取消后，SDK 自动保留已成功回执并把余项标为未尝试：

```go
package component

import (
	"context"
	"io"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

type mediaInstance struct {
	core        adapter.Core
	sendTextAPI func(ctx context.Context, to, text string) (string, error)
	uploadImage func(ctx context.Context, to string, r io.Reader) (string, error)
	sendURLAPI  func(ctx context.Context, to, url string) (string, error)
}

func (i *mediaInstance) SendPlan(_ context.Context, to string, chain message.Chain) ([]adapter.SendOperation, *errcode.Error) {
	ops := make([]adapter.SendOperation, 0, len(chain))
	for idx, seg := range chain {
		index := uint32(idx)
		switch s := seg.(type) {
		case message.TextSegment:
			text := s.Text
			ops = append(ops, adapter.SendOperation{
				SegmentIndexes: []uint32{index},
				Execute: func(ctx context.Context) (*message.SendResult, *errcode.Error) {
					id, err := i.sendTextAPI(ctx, to, text)
					if err != nil {
						return adapter.Rejected(), errcode.Unavailable.New(err.Error())
					}
					if id == "" {
						return adapter.Accepted(), nil // 平台已确认接收但无消息 ID。
					}
					return adapter.Accepted(id), nil
				},
			})
		case message.ImageSegment:
			src := s.Source
			ops = append(ops, adapter.SendOperation{
				SegmentIndexes: []uint32{index},
				Execute: func(ctx context.Context) (*message.SendResult, *errcode.Error) {
					return i.sendImage(ctx, to, src)
				},
			})
		default:
			return nil, errcode.Unsupported.Errorf("segment %d is not supported", idx)
		}
	}
	return ops, nil
}

func (i *mediaInstance) sendImage(ctx context.Context, to string, src message.MediaSource) (*message.SendResult, *errcode.Error) {
	if src.HTTPSURL != "" {
		id, err := i.sendURLAPI(ctx, to, src.HTTPSURL)
		if err != nil {
			return adapter.Rejected(), errcode.Unavailable.New(err.Error())
		}
		return adapter.Accepted(id), nil
	}
	if src.MediaRef == "" {
		return adapter.Rejected(), errcode.InvalidArgument.New("image requires https_url or media_ref")
	}

	// 需要把临时 URL 交给平台拉取时，可使用 MediaURL：
	// mediaURL, _, err := i.core.MediaURL(ctx, src.MediaRef, "")
	// 需要手动分块读取时，可循环调用 i.core.ReadMedia(ctx, src.MediaRef, offset, 64<<10)。
	body, err := adapter.OpenMedia(ctx, i.core, src.MediaRef)
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.New(err.Error())
	}
	defer body.Close()

	id, err := i.uploadImage(ctx, to, body)
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.New(err.Error())
	}
	return adapter.Accepted(id), nil
}
```

| 媒体读取方式 | 用途 |
| --- | --- |
| `adapter.OpenMedia(ctx, core, token)` | 以 `io.ReadCloser` 流式读取 Core 授权媒体，适合直接上传 |
| `core.ReadMedia(ctx, token, offset, length)` | 按 1 B–1 MiB 分块随机读取，适合断点或自定义分片上传 |
| `core.MediaURL(ctx, token, baseURL)` | 获取带过期时间的只读临时 URL，供支持 URL 拉取的平台使用 |

## 声明消息格式

SDK 根据实例实现的单段方法自动推导标准格式；使用 `ChainSender` 或 `SendPlanner` 时，通过 `Registry.Support` 显式声明支持的标准格式及 `FormatPolicy`，用 `Registry.WithCombinations` 声明组合规则，用 `Registry.WithCheck` 绑定只读预检方法。

预检只读取消息链和 Core 已授权的元数据，不读取媒体内容、不发平台请求也不签发按钮。决定组合的关键元数据缺失时返回 `message.SupportUnknown`，实际发送阶段执行相同规则：

```go
package component

import (
	"context"
	"unicode/utf8"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func registerFormats(r *adapter.Registry[*formatInstance]) {
	r.Support(message.StandardText.Key(), adapter.FormatPolicy{
		TextLimit: &message.TextLimit{Max: 4096, Unit: message.TextUnicodeCodePoints},
	}).Support(message.StandardImage.Key(), adapter.FormatPolicy{
		Sources:   []message.MediaSourceName{message.SourceHTTPSURL, message.SourceMediaRef},
		TextLimit: &message.TextLimit{Max: 1024, Unit: message.TextUnicodeCodePoints},
	}).WithCombinations(message.CombinationRule{
		Name:        "image_caption",
		Formats:     []string{"image", "text"},
		Description: "At most one image with an optional text caption.",
	}).WithCheck((*formatInstance).CheckMessage)
}

type formatInstance struct{ adapter.Instance }

func (*formatInstance) CheckMessage(_ context.Context, _ string, chain message.Chain) (message.SupportStatus, *errcode.Error) {
	images := 0
	for _, seg := range chain {
		switch s := seg.(type) {
		case message.TextSegment:
			if utf8.RuneCountInString(s.Text) > 4096 {
				return message.SupportUnsupported, errcode.InvalidArgument.New("text exceeds 4096 code points")
			}
		case message.ImageSegment:
			images++
			if images > 1 {
				return message.SupportUnsupported, errcode.InvalidArgument.New("rule image_caption allows at most one image")
			}
			// 决定是否支持动画等分支所需的 MIME 未知时，返回 SupportUnknown。
			if s.Source.MediaRef != "" && s.Source.MIME == "" {
				return message.SupportUnknown, nil
			}
		}
	}
	return message.SupportSupported, nil
}
```

### 入站引用快照

入站消息引用同会话历史消息时，可在 `ReferenceSegment.Snapshot` 中附带原文、发件人和时间供插件直接读取，来源必须属于同一会话目标：

```go
package component

import (
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func buildQuotedMessage(account *adapter.Context, chatID, msgID, replyToID, replyAuthorID, replyAuthorName, replyText string, replyAt time.Time) *message.Event {
	base := account.Chat(chatID, message.ChatGroup).Actor("alice", "Alice").At(time.Now()).Base()
	quote := message.Quote(message.Ref(base.Session, replyToID))
	quote.Snapshot = &message.ForwardItem{
		OccurredAt: replyAt,
		Source: &message.ForwardSource{
			ExternalUserID: replyAuthorID,
			DisplayName:    replyAuthorName,
		},
		Chain: message.Chain{message.Text(replyText)},
	}
	return adapter.MessageCreated(base, message.CreatedPayload{
		PlatformMessageID: msgID,
		Chain:             message.Chain{quote, message.Text("Agreed.")},
	})
}
```

## 平台历史补拉

支持[历史补拉](../advanced/history.md#平台补拉)的实例可实现 `adapter.HistoryReader`。对不支持的会话类型返回 `false`；`PullHistory` 按 `Session`、`[Since, Until)` 和 `Limit` 读取一页，把平台续页令牌放进 `NextToken` 并在下次从 `Token` 读取。仅在平台明确证明区间完整时设置 `Coverage.Complete = true`，部分成功时同时返回页面与错误：

```go
package component

import (
	"context"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/history"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

var _ adapter.HistoryReader = (*historyInstance)(nil)

type historyInstance struct {
	adapter.Instance
	fetchPage func(ctx context.Context, chatID string, since, until time.Time, limit uint32, token string) ([]history.Record, string, bool, error)
}

func (*historyInstance) SupportsHistory(chatType message.ChatType) bool {
	return chatType == message.ChatGroup || chatType == message.ChatPrivate
}

func (i *historyInstance) PullHistory(ctx context.Context, req history.PullRequest) (*history.Page, error) {
	target, err := adapter.ParseChatTarget(req.Session)
	if err != nil {
		return nil, err
	}
	records, nextToken, complete, fetchErr := i.fetchPage(ctx, target.ChatID, req.Since, req.Until, req.Limit, req.Token)
	page := &history.Page{
		Records:   records,
		NextToken: nextToken,
		Coverage: history.Coverage{
			Since:    req.Since,
			Until:    req.Until,
			Complete: complete && fetchErr == nil,
		},
	}
	// 部分成功时同时保留已读记录和错误。
	return page, fetchErr
}
```

## 平台命令菜单

平台支持命令菜单时，在实例上实现 `adapter.CommandMenuController`，SDK 冻结注册表时会自动声明 `commands.sync` 能力。Core 负责跨语言拆分、归属追踪及自动/手动模式；Adapter 每次只读写单个位置（范围加语言）的整份菜单，并完整返回平台错误：

```go
package component

import (
	"context"
	"sync"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/command"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

var _ adapter.CommandMenuController = (*menuInstance)(nil)

type menuKey struct {
	scopeType command.MenuScopeType
	chatID    string
	userID    string
	lang      string
}

type menuInstance struct {
	adapter.Instance
	autoSync bool
	clearOff bool
	mu       sync.RWMutex
	menus    map[menuKey][]adapter.CommandMenuEntry
}

func (i *menuInstance) CommandMenuConfig() adapter.CommandMenuConfig {
	return adapter.CommandMenuConfig{
		AutoSyncCommands:       i.autoSync,
		ClearCommandsOnDisable: i.clearOff,
	}
}

func (i *menuInstance) SetCommandMenu(_ context.Context, menu adapter.CommandMenu) *errcode.Error {
	if menu.Scope.Type != command.MenuDefault && menu.Scope.Type != command.MenuChat {
		return errcode.Unsupported.Errorf("menu scope %q is not supported", menu.Scope.Type)
	}
	key := menuKey{menu.Scope.Type, menu.Scope.ChatID, menu.Scope.UserID, menu.LanguageCode}
	i.mu.Lock()
	i.menus[key] = append([]adapter.CommandMenuEntry(nil), menu.Commands...)
	i.mu.Unlock()
	return nil
}

func (i *menuInstance) GetCommandMenu(_ context.Context, scope adapter.CommandMenuScope, languageCode string) ([]adapter.CommandMenuEntry, *errcode.Error) {
	key := menuKey{scope.Type, scope.ChatID, scope.UserID, languageCode}
	i.mu.RLock()
	entries := append([]adapter.CommandMenuEntry(nil), i.menus[key]...)
	i.mu.RUnlock()
	return entries, nil
}

func (i *menuInstance) DeleteCommandMenu(_ context.Context, scope adapter.CommandMenuScope, languageCode string) *errcode.Error {
	key := menuKey{scope.Type, scope.ChatID, scope.UserID, languageCode}
	i.mu.Lock()
	delete(i.menus, key)
	i.mu.Unlock()
	return nil
}
```

插件侧如何管理平台菜单见[平台命令菜单](../tutorial/commands.md#平台命令菜单)。
