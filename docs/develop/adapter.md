---
title: 编写 Adapter
description: 把一个新的聊天平台接入 AlonaBot。
---

Adapter 负责和一个聊天平台通信：把平台上的消息转成统一格式交给 Core，把 Core 要发的消息发到平台上。

这一页用定时器模拟入站消息，演示 Adapter 的事件交付与发送接口。接入平台时，将定时器替换为平台消息接收逻辑。

## 创建工程

沿用[快速上手](../quick-start.md)中的CLI，在已有 Go module 之外创建工程。

```sh
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
```

工程 `alonabot-adapter-demo/` 包含：

| 路径 | 用途 |
| --- | --- |
| `adapter.go` | Adapter 代码 |
| `plugin.yaml` | 组件信息 |
| `adapter_config_schema.json` | 每个账号的设置项 |
| `go.mod` | Go module 与依赖 |

`--adapter-id demo` 指定平台标识。用户身份如 `demo:alice`，会话 SID 则以账号实例名开头，例如 `one:private:alice`。

## Adapter 与 Instance 接口

Adapter 要实现 `sdk/adapter` 包里的两个接口：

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

Core 为每个已配置的账号调用一次 `Start`。`Registry` 声明平台能力，并将处理器绑定到实例类型。

`req.Config` 只读当前账号在 `adapter_config_schema.json` 中声明的字段，Core 托管和独立 Bot 的写法相同。可以用 [`Bind`](../reference/config-schema.md#bind)，也可以直接用 `req.Config.String("name")`。`req.ConfigJSON` 还保留未声明的键。两者都可能包含密钥，不要写进日志。

## 完整代码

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

// New 是工程的入口。
func New() adapter.Adapter[*instance] { return demo{} }

// Registry 登记平台的入站消息能力。
func (demo) Registry() *adapter.Registry[*instance] {
	return adapter.NewRegistry[*instance](adapterID).WithCapabilities(
		message.Capability{Name: "message.created", Version: 1, Supported: true},
	)
}

func (demo) Start(ctx context.Context, req adapter.StartRequest, core adapter.Core) (*instance, error) {
	// 1. 读取这个账号的设置
	var config struct {
		Name string `json:"name"`
	}
	if err := req.Config.Bind(&config); err != nil {
		return nil, err
	}

	// 2. 开始接收消息。真实的 Adapter 在这里连接平台。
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

// receive 每 10 秒假装收到一条消息。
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

// SendText 记录一次文本发送并返回物理回执。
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

账号的设置：

```json title="adapter_config_schema.json"
{
  "name": { "type": "string", "description": "Display name", "default": "Demo Bot" }
}
```

格式和插件的[配置项](../reference/config-schema.md)相同。

## 运行

Adapter 需要至少一个账号才会启动。在 `data/core_config.json` 里加上：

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

和[快速上手](../quick-start.md)里的插件一起运行：

```sh
alonabot run . ../alonabot-plugin-hello
```

每 10 秒日志里出现一次：

```text
private alice ← Hello AlonaBot
```

调用链为：Adapter 交付 `/hello` → Core 路由到插件 → 插件回复 → Core 调用 实例的 `SendText`。

用 Go 单独运行 Adapter 或将其注册到同进程 Core，见[嵌入与独立运行](../tutorial/embedded.md)。

## 从第三方源码调试

要修改第三方 Adapter 本身，先取得源码，使用带有 `plugin.yaml` 的工程目录。开发目录由 CLI 在本地编译、加载，支持第三方 Adapter，无需加入 Core 的官方仓库映射。账号字段按该项目的 `adapter_config_schema.json` 和说明填写。

例如，QQ Adapter 源码在 `./qq-adapter`，业务插件源码在 `./my-plugin`，两者一起热开发：

```sh
alonabot run ./qq-adapter ./my-plugin --data-dir ./qq-source-data --log-level debug
```

Core 启动后，在同一工作目录的另一终端添加账号。下面假定 `plugin.yaml` 中的 `id` 是 `alonabot-adapter-qq`，请替换成实际值：

```fish
set -gx ALONABOT_ADMIN_TOKEN '这次启动的管理 token'
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-source-data
```

保存任一工程的代码后，CLI 自动重新编译并重启对应组件。这里使用独立数据目录：同一数据目录中，开发组件与已安装组件的 ID 或 Adapter 平台标识冲突时，Core 会拒绝启动。

## Adapter 方法

### 交付消息：core.Deliver

收到平台的消息后，转成 `message.Event` 交给 Core。必须填对的字段：

| 字段 | 含义 |
| --- | --- |
| `ID` | 这个事件的标识，同一个账号内不重复 |
| `Type` | 事件类型，新消息是 `message.created` |
| `Session` | 会话标识，用 `message.SID(实例名, 会话类型, 会话ID, 话题ID)` 生成 |
| `ChatType` | `message.ChatPrivate`、`message.ChatGroup` 或 `message.ChatChannel` |
| `Actor.ExternalUserID` | 发消息的用户在平台上的 ID |
| `Payload` | 事件内容。`ToMe` 表示这条消息是不是发给机器人的（私聊、被 @、回复机器人） |

身份信息必须来自平台，**不能用消息内容里自称的身份**。Core 根据这里的用户 ID 判断权限。

`Deliver` 的最后一个参数是「游标」，见下面的[断线续传](#断线续传)。

### 发送消息：SendText 与 SendChain

按平台支持的格式实现 `adapter.TextSender`、`adapter.ImageSender` 等标准接口。SDK 分派片段并汇总物理回执。平台自行发送整条消息链时，实现 `adapter.ChainSender`，用 `adapter.NewReceipt` 记录各次平台操作。`PartResults` 的 `SegmentIndexes` 对应原始消息链下标，从零开始。部分失败时同时返回已完成的操作与原始错误。平台可能已在超时前收到了消息，自动重试可能导致重复发送。

### 声明能力：Registry

SDK 根据实例方法推导标准发送能力。用 `Registry.WithCapabilities` 声明入站事件等额外能力。Core 在发送前拒绝不支持的格式。

| 名称 | 含义 |
| --- | --- |
| `message.created`、`message.edited`、`message.deleted` | 能通知这类事件 |
| `member.joined`、`member.left` | 能通知进群、退群 |
| `message.send` | 能发消息 |
| `message.edit` | 能编辑已发出的消息（还要实现 `adapter.Editor` 接口） |
| `message.buttons`、`button.clicked` | 能发按钮、能通知点击 |
| `message.album` | 能把多张图片合成一条 |
| `message.reference` | 能引用回复 |
| `message.markdown` | 能显示格式化文字 |

能力声明应与 Adapter 实现一致。

### 停止：Stop

停止接收消息并等接收的协程结束后再返回。`Stop` 返回后不能再调用 `core.Deliver`。

## 平台历史补拉 {#history-reader}

支持[历史补拉](../advanced/services.md#message-history)的实例可实现 `sdk/adapter.HistoryReader`：

```go
type HistoryReader interface {
    SupportsHistory(chatType message.ChatType) bool
    PullHistory(context.Context, history.PullRequest) (*history.Page, error)
}
```

`SupportsHistory` 对不支持的会话类型返回 `false`。`PullHistory` 按 `Session`、`[Since, Until)` 和 `Limit` 读取一页，将平台续页令牌放进 `NextToken`，下一次从 `Token` 读取。仅在平台明确证明覆盖完整时设置 `Coverage.Complete`。部分成功时同时返回页面和错误。

## 断线续传

很多平台按顺序给消息编号，Adapter 重启后可以从上次的位置继续收。这个位置就是游标：

```go
accepted, err := core.Deliver(ctx, event, []byte(strconv.FormatInt(updateID, 10)))
```

下次启动时，从 `req.Cursor` 读取上次保存的进度。

游标的内容由你决定，Core 只负责保存。不需要时传 `nil`。

## 启动时检查账号

`Start` 里应该先验证设置是否可用（比如用 token 请求一次平台的「我是谁」接口），失败就返回错误。这样机器人主人填错 token 时能立刻在界面上看到原因，而不是「启动成功但收不到消息」。

连接在运行中永久断开（比如 token 被吊销）时，调用 `core.ReportFailure` 告诉 Core 这个账号不能用了。

## 平台特有的权限

用 `permission.Platform` 定义 `demo.group_owner` 等权限，以 `Registry.Permissions` 登记，并把平台验证过的权限填入 `Actor.Permissions`。把定义放在公开的共享包里供插件作者使用。

## 平台特有的事件和消息片段

在共享包中使用 `event.Event[T](名称, 版本)` 和 `message.ExtensionFormat[T](名称, 版本)` 定义扩展。通过 `Registry.Events` 登记事件，通过 `Registry.Messages(adapter.Handle(definition, (*instance).SendExtension))` 将扩展片段绑定到实例发送方法。SDK 根据载荷类型推导 Schema。插件可将事件定义传给 `p.On(definition)` 订阅，用片段定义的 `Segment(payload)` 构造出站片段。

## 平台命令菜单

平台有命令菜单时，声明 `commands.sync` 能力并实现 `adapter.CommandMenuController`：

- `CommandMenuConfig()` 返回账号的 `AutoSyncCommands` 和 `ClearCommandsOnDisable` 设置。
- `SetCommandMenu`、`GetCommandMenu`、`DeleteCommandMenu` 每次只处理一个位置（范围加语言）的整份菜单。

跨语言拆分、归属和自动或手动模式由框架处理；Adapter 只负责把整份菜单写到平台，并完整返回平台错误。插件侧的用法见[平台命令菜单](../tutorial/commands.md#平台命令菜单)。

## 接收平台的回调

在 Adapter 对象上实现 `adapter.HTTPRegistrar`，并导入 `sdk/web`。SDK 在每次 Session 启动时调用一次 `RegisterHTTP`，返回后冻结路由登记器。组件级路由由 Adapter 对象登记。

```go
func (demo) RegisterHTTP(routes web.Registrar) {
	routes.HTTP(http.MethodPost, "/webhook").Auth(web.AuthPlatformToken).Handle(http.HandlerFunc(handleWebhook))
}
```

路由地址是 `<base_url>/plugins/<组件ID>/webhook`。`web.AuthPlatformToken` 公开该地址，由 `handleWebhook` 验证平台凭证。`web.AuthStatic` 用于公开的 GET 和 HEAD 静态资源。省略 `Auth` 时要求有效的 Core 管理会话。

## 测试

把平台的接口换成本地的模拟服务（用 `net/http/httptest`），在测试里启动它，让 Adapter 连过去。这样可以测试断线、超时、平台返回错误等真实环境里难以重现的情况。

配合 `plugintest` 测试「插件 + 你的 Adapter」时，用 `plugintest.New(t).Plugin(p).Adapter("demo", definitions...).Start()` 让测试平台使用你的平台标识和权限声明。

## 发布

和插件相同，见[打包与发布](../advanced/publish.md)。组件 ID 用 `alonabot-adapter-` 开头。

## 账号配置页面

扫码登录、授权跳转与 token 校验可放进 Adapter 自己的账号页面，WebUI 在添加或编辑账号时打开。在同一个 `RegisterHTTP` 方法里登记：

```go
routes.HTTP(http.MethodGet, "/account/").PageTitle("Connect account").PagePurpose(web.PageInstanceConfig).Handle(http.HandlerFunc(serveAccountPage))
```

WebUI 注入公共脚本，页面通过 `AlonaBot.getConfigContext()` 读取创建或编辑模式、账号 ID 与当前配置，通过 `AlonaBot.completeConfig({patch})` 提交配置补丁。

- 每个 Adapter 最多一个账号配置页面，`PageTitle` 必填，`Auth` 保持零值（要求登录）。
- `getConfigContext()` 返回 `mode`（`create` 或 `edit`）、`instance_id`、当前表单配置（密钥只有脱敏值）和实例配置 Schema。`create` 模式的 `instance_id` 只是草稿名，不要用它保存数据；登录任务用 Adapter 自己生成的随机 ID。
- `completeConfig({patch})` 按 RFC 7396 合并进表单，仍由用户在对话框里保存：省略的字段保留原值，`null` 删除字段。新增或替换密钥时写明文，保留原密钥时省略该字段。
- 不在账号配置对话框里时，这两个调用都以 `FAILED_PRECONDITION` 拒绝。
- 运行中需要刷新的凭据由 Adapter 按账号 ID 存在自己的存储里，配置里只放账号标识。查询登录状态用约两秒一次的轮询。

扫码登录时，拿到平台的扫码文本后调用 WebUI 注入的 API：

```js
AlonaBot.renderQRCode(document.getElementById("login-code"), loginURL, { size: 256 });
```

它把容器内容替换成跟随主题的二维码 SVG。

## 实时联调

```fish
alonabot adapter instance list
alonabot adapter actions main
```

先查询账号提供的操作与输入 Schema。账号操作用 `alonabot adapter call main <操作> --params '{}'`，会话操作用 `alonabot adapter call <操作> --to <SID> --params '{}'`。Go 工具可使用 `sdk/debug` 访问同一管理接口。

## 声明消息格式

注册表根据实例的发送接口推导标准格式。用 `Registry.Support` 补充来源与长度策略，用 `Registry.WithCombinations` 声明编排规则，用 `Registry.WithCheck((*instance).CheckMessage)` 绑定预检方法。扩展片段也应声明用途。支持情况未知时查询返回 `unknown`。

预检只读取消息和 Core 授权的元数据；媒体读取、平台请求、按钮签发及租约创建放在实际发送阶段。缺少决定组合的元数据时返回 `SupportUnknown`，发送阶段也要执行同样的规则。

入站引用可携带 `ReferenceSegment.Snapshot`，来源须属于同一目标，保留原文和时间供插件读取。
