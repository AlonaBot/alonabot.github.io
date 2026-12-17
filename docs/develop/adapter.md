---
title: 编写 Adapter
description: 把一个新的聊天平台接入 AlonaBot。
---

Adapter 负责和一个聊天平台通信：把平台上的消息转成统一格式交给 Core，把 Core 要发的消息发到平台上。

这一页用定时器模拟入站消息，演示 Adapter 的事件交付与发送接口。接入平台时，将定时器替换为平台消息接收逻辑。

## 创建工程

使用 Go 1.27.1 或更高版本。把 `CORE_REV` 设为支持组件协议 3 的 Core 标签或提交哈希，CLI、Adapter 和测试插件使用同一版本。开发版 CLI 不会自动给新工程写入 SDK 版本，因此这里显式指定。在已有 Go module 之外创建工程：

```sh
go install "github.com/AlonaBot/AlonaBot/cmd/alonabot@${CORE_REV}"
alonabot init alonabot-adapter-demo --role adapter --adapter-id demo
cd alonabot-adapter-demo
go get "github.com/AlonaBot/AlonaBot@${CORE_REV}"
go mod tidy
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

使用 `adapter.New(namespace, Start)` 声明平台和账号启动函数。SDK 从 `Start` 的返回值推导实例类型。实例只需实现：

```go
type Instance interface {
    Account() adapter.Account
    Stop(context.Context) error
}
```

用 `Use` 组合接受 `*adapter.Registry[*Instance]` 的普通注册函数。启动时冻结注册内容，运行期间不会动态改变。Core 为每个账号独立调用 `Start(ctx *adapter.Context)`。在启动阶段通过当前上下文使用限时平台请求；后台接收使用由 `Stop` 取消并等待的独立上下文。

`ctx.Config()` 只读取 `adapter_config_schema.json` 声明的字段。托管账号和独立 Bot 都可以直接取值，或用 `ctx.Config().Bind(&cfg)` 一次[绑定结构体](../reference/config-schema.md#bind)。`ctx.ConfigJSON` 还保留未声明的键。两者都可能含有凭据，不要写入日志。`ctx.InstanceID` 和 `ctx.Cursor` 是本实例的身份与已保存接收位置，`ctx.DataDir` 为组件数据目录，多账号文件按实例名分开，`ctx.Core` 提供事件、游标和已授权的媒体服务。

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

在同级目录准备[快速上手](../quick-start.md)中的 `/hello` 插件。已有该工程时跳过 `init`，确认 SDK 版本一致后一起运行：

```sh
alonabot init ../alonabot-plugin-hello
(cd ../alonabot-plugin-hello && go get "github.com/AlonaBot/AlonaBot@${CORE_REV}" && go mod tidy)
alonabot run . ../alonabot-plugin-hello
```

每 10 秒日志里出现一次：

```text
private alice ← Hello AlonaBot
```

调用链为：Adapter 交付 `/hello` → Core 路由到插件 → 插件回复 → Core 调用实例的 `SendText`。

连接 Core 的独立适配器进程可调用 `adapter.Run(demo.New())`，也可在构建时直接组合 `adapter.New(Demo, Start).Use(registerEvents).Run()`。宿主内直连 Bot 与同进程 Core 参见[嵌入与独立运行](../tutorial/embedded.md)。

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

### 上报事件：Emit 与 EmitBatch

接收平台消息后构造 `message.Event`。上例以 `ctx.Chat(...).Actor(...).At(...)` 构造会话、发件人和真实时间，通过 `adapter.MessageCreated` 填入消息 ID、内容和是否发给机器人的 `ToMe`。SDK 补齐平台、账号、实例和 Actor 的实例归属；不能从消息正文推断身份或权限。也可直接填写结构体，提供 `message.SID(实例名, 会话类型, 会话ID, 话题ID)` 和实际载荷。

单条上报用 `Emit`。平台更新有多个事件时，用 `EmitBatch` 将事件和可选游标一次交付；见下面的[断线续传](#断线续传)。

### 发送消息：单段、整链和计划

实例可实现单段 Sender，例如 `TextSender`。平台若一次接收整链，实现 `ChainSender` 并用 `NewReceipt` 记录物理回执。若一条逻辑消息需要多次请求，实现 `SendPlanner`，提交有序的 `SendOperation`，为每步填写原片段的零基下标和执行回调。整链与计划通过 `Registry.Support` 声明支持的标准格式，不需要额外实现单段方法。

SDK 优先执行计划，其次整链，最后逐段发送。每条消息只走一条路径，失败不换模式重发。计划先分组，仅在执行本步时通过 `OpenMedia`、`ReadMedia` 或 `MediaURL` 读取和上传本步媒体；传入本步的 context。首项失败或取消后，回执保留已接受的消息和当前错误，并标记余项未尝试。平台已接受但不提供 ID 时使用 `adapter.Accepted()`，不要把它记为投递未知。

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

停止接收消息并等接收的协程结束后再返回。`Stop` 返回后不能再调用 `Emit / EmitBatch`。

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
next := []byte(strconv.FormatInt(updateID, 10))
admissions, err := core.EmitBatch(ctx, events, adapter.Cursor(next))
```

一次平台更新产生多条事件时，按原顺序合为一个批次。单条事件用 Emit，只有游标时用 SaveCursor。省略 Cursor 保留原值；显式传 adapter.Cursor(nil) 清空。下次启动从实例上下文的 Cursor 读取已保存进度。

Core 先验证整个批次，再在同一事务保存会话、菜单成员状态和游标。admissions 按输入顺序返回入队结果。某项为 false 表示它未获接纳，但游标已提交，不要重放整批。事务提交后、队列处理前退出仍可能丢失事件。独立 Bot 在所有回调成功后才保存游标。

## 启动时检查账号

`Start` 里应该先验证设置是否可用（比如用 token 请求一次平台的「我是谁」接口），失败就返回错误。这样机器人主人填错 token 时能立刻在界面上看到原因，而不是「启动成功但收不到消息」。

连接在运行中永久断开（比如 token 被吊销）时，调用 `core.ReportFailure` 告诉 Core 这个账号不能用了。

## 平台特有的权限

用 `permission.Platform` 定义 `demo.group_owner` 等权限，以 `Registry.Permissions` 登记，并把平台验证过的权限填入 `Actor.Permissions`。把定义放在公开的共享包里供插件作者使用。

## 平台特有的事件和消息片段

在共享包中用 `event.Chat[T](名称, 版本)` 声明会话事件，用 `event.Account[T](名称, 版本)` 声明无会话的账号事件。适配器用 `Registry.Events` 登记，通过同一定义的 `New` 构造带类型化载荷的事件，再用 `Emit` 或 `EmitBatch` 发出。插件用 `p.On` 或 `p.OnAccount` 订阅。SDK 从载荷类型推导 Schema。

在共享包定义平台片段，发送方直接调用 `Face(payload)`，适配器通过 `FaceDef` 注册或解码：

```go
var FaceDef, Face = message.Define[FacePayload](OneBot11).
    Name("face").
    Description("发送 QQ 原生表情").
    Example(FacePayload{ID: "76"}).
    Export()
```

单段实现使用 `r.Messages(FaceDef.Handle((*Instance).SendFace))`。现有整链实现使用 `FaceDef.Directions(true, true)` 表示既可接收也可发送。使用原生编解码时，`FaceDef.Encode(encodeFace).DecodeFrom("face", decodeFace)` 产生一份注册，交给 `Registry.Messages` 和 `codec.Register`。仅使用 `DecodeFrom` 的格式只提供接收能力，不能用于发送。

`message.NewCodec` 由平台提供原生判别键。每项输入可转换为零、一个或多个结果，SDK 保留输入下标。未登记的原生类型默认报错；适配器可显式设置 `OnUnknown` 来转换或保留原文，原文类型还须在注册表声明方向。嵌套载荷的媒体、引用和按钮继续由 Core 验证和授权。

## 声明和发现平台动作

给上面的示例加一个会话查询。导入 `"github.com/AlonaBot/AlonaBot/sdk/action"`，将 `New` 里的模块改为 `Use(registerEvents, registerActions)`。示例返回账号配置的名称和实际会话 ID，无需另写 Core 端点或客户端公开名单。

```go
type InspectChat struct {
    IncludeName bool `json:"include_name" description:"Include the configured account name"`
}

type ChatDetails struct {
    ChatID string `json:"chat_id"`
    Name string `json:"name,omitempty"`
}

// InspectDef 登记 demo.inspect_chat v1，Inspect 供插件直接调用。
var InspectDef, Inspect = action.Chat[InspectChat, ChatDetails](Demo).
    Description("Read the current chat ID and optional account name").
    Example(InspectChat{IncludeName: true}).
    Effect(action.ReadOnly).
    Export()

func registerActions(r *adapter.Registry[*instance]) {
    r.Actions(InspectDef.Handle((*instance).inspect))
}

func (i *instance) inspect(_ context.Context, to adapter.ChatTarget, p InspectChat) (ChatDetails, error) {
    result := ChatDetails{ChatID: to.ChatID} // 由 Core 核对会话，不从参数里重复取群号。
    if p.IncludeName {
        result.Name = i.name
    }
    return result, nil
}
```

默认名称取参数类型的 snake_case，保留 `Params` 等后缀。复用参数类型、使用匿名类型或需要保留已有标识时写 `.Name("inspect_chat")`。`.Version(2)` 声明新版本，不自动降级。账号动作改用 `action.Account`，处理函数去掉 `adapter.ChatTarget`。正式项目把共享定义和载荷放在公开包，插件不依赖平台连接实现。

命令回调可直接用 `demo.Inspect(c, demo.InspectChat{IncludeName: true})` 查询当前会话；切换目标时将 `c` 换成 `demo.Demo.Client(c).To(sid)`，不改变调用者权限。平台能返回部分数据时用 `HandleResult` 绑定，在插件中调用 `InspectDef.CallRaw`。即使报错，非空结果仍保留 `Raw` 和 `Value`；没有响应体和解码出的零值不同。

可选能力先从运行实例查询，不假定每个账号都提供：

```go
func inspectAvailable(c *sdk.CommandContext) (bool, error) {
    client, err := c.Adapter() // 也可用 c.AdapterFor(sid) 或 c.AdapterFor(instanceID) 指定其他目标。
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

示例导入主模块的 `sdk` 和 `sdk/message`。`Actions()`、`Messages()`、`Events()`、`Permissions()` 分别列出当前实例已授权的目录。动作和格式按**名称与版本**查找，扩展格式用 `Inbound`、`Outbound` 区分收发方向，`Combinations()` 描述组合限制。可用性未知不代表授权，执行时仍会核对账号、目标、权限和最新 Agent 策略。实例重启后要重新取得客户端并发现。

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
