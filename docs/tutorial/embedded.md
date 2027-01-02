---
title: 嵌入与独立运行
description: 从 Go 主程序启动机器人，或在已有应用中运行 Core。
---

| 需要做什么 | 入口 |
| --- | --- |
| 本地试插件，或把机器人部署成一个可执行文件 | [`Run()`](#从-main-运行机器人) |
| 让已有 Go 应用管理 Core 的生命周期和 HTTP | [`Start(ctx)`](#嵌入已有-go-应用) |
| 只在一个平台账号上收发消息、发告警 | [独立运行 Adapter](standalone-adapter.md) |

## 从 main 运行机器人

使用 Go 1.27.5 或更新版本。将下面的代码保存为 Go module 中的 `main.go`，并用 `go get github.com/AlonaBot/AlonaBot@v0.8.0` 固定 Core 依赖。

```go title="main.go"
package main

import (
	"log"

	"github.com/AlonaBot/AlonaBot/embedded"
	"github.com/AlonaBot/AlonaBot/sdk"
)

func main() {
	p := sdk.NewPlugin()
	p.Command("hello").Handle(func(c *sdk.CommandContext) error {
		return c.Reply("Hello!")
	})
	if err := embedded.New().Plugin(p).Console().Run(); err != nil {
		log.Fatal(err)
	}
}
```

```sh
go run .
```

在终端输入 `/hello`，收到 `Hello!` 后按 Ctrl-C 退出。`Run` 处理 SIGINT 和 SIGTERM，开启管理监听，缺省使用工作目录下的 `data/`。部署时可用 `go build` 编译，按需要省略 `Console()`。要让 CLI 扫描组件工程资源并注入构建，见 [alonabot build](../reference/cli.md#alonabot-build)。

## 嵌入已有 Go 应用

链接 Core 前检查宿主依赖。Core 使用 `modernc.org/sqlite`，与 `github.com/glebarez/go-sqlite` 在同一个程序中会重复注册 `sqlite`。需要 GORM 时可选用与 Core 共用驱动的 `github.com/libtnb/sqlite`。只用 `sdk/adapter` 的独立 Bot 不引入 Core 或 SQLite。

将下面的函数加入已有 HTTP 服务。使用官方 Telegram Adapter，`plugin` 是宿主构造的插件，`values` 是它的配置，`pluginID` 是它的组件 ID。`account` 包含 Telegram 账号配置，如 `map[string]any{"token": token}`。按应用的实际域名和管理员平台用户 ID 修改 `BaseURL`、`Admin`。每个机器人账号只在一个节点启动。

```sh
go get github.com/AlonaBot/alonabot-adapter-telegram@v0.7.1 github.com/AlonaBot/AlonaBot@v0.8.0
```

```go
import (
	"context"
	"net/http"

	"github.com/AlonaBot/AlonaBot/embedded"
	"github.com/AlonaBot/AlonaBot/sdk"
	telegram "github.com/AlonaBot/alonabot-adapter-telegram"
)

func startBot(ctx context.Context, mux *http.ServeMux, plugin *sdk.Plugin,
	pluginID string, account, values map[string]any) (*embedded.Core, error) {
	core, err := embedded.New().
		DataDir("./bot-data").
		BaseURL("https://example.com/bot").
		Adapter(telegram.New()).
		Instance("telegram", "mybot", account).
		Plugin(plugin).
		PluginConfig(pluginID, values).
		Admin("telegram:123456").
		Start(ctx)
	if err != nil {
		return nil, err
	}
	mux.Handle("/bot/", http.StripPrefix("/bot", core.Handler()))
	return core, nil
}
```

- **HTTP**：`BaseURL` 的路径与挂载前缀一致，用于生成媒体和回调地址。反向代理须保留请求的公开 Host，Core 会校验主机名。`Handler()` 提供公开插件路由、平台回调和媒体，需要管理登录的接口返回 401。需要管理 API 或插件页面时，在建造者上调用 `Listen("127.0.0.1:7650")` 开启管理监听。访问时同样使用 `BaseURL` 的主机名。
- **停止**：用 `context.WithCancel` 创建启动 context，宿主退出时先调用 `cancel()`，再检查 `core.Wait()` 的错误。启动失败会清理已启动的资源。
- **宿主与日志**：`Start` 由宿主处理信号和终端；Core 不替换默认 `slog`，不改环境变量、工作目录或进程内存上限。使用 `Start(ctx)` 时，普通 `slog` 调用由宿主直接处理，组件转发的日志保留组件 ID 和调用关联。嵌入启动关闭文件日志和调用追踪。组件间仍使用回环地址的随机端口。同进程插件未捕获的 panic 会让宿主退出；需要进程隔离时，把插件作为安装组件运行。
- **代理**：Core 的 `proxy` 作用于本 Core 和它启动的独立组件进程。同进程组件是否读取宿主的代理环境由组件决定。上例中的 Telegram 账号默认直连；需要走宿主代理时，在 `account` 中设置 `"proxy_mode": "core"`，并在启动宿主前设置 `HTTPS_PROXY`。
- **数据与配置**：接收进度、任务、会话历史和插件 KV 保存在 `DataDir`。省略它时用停止后删除的临时目录。插件可通过构造函数接收宿主的数据库。`Instance` 和 `PluginConfig` 仅作用于同一个建造者登记的组件，完整替换对应账号和插件的有效配置，管理端只读，可查看脱敏值。配置与 `Admin` 传入的管理员都保留在内存中。安装组件仍在数据目录或管理端配置。
- **多个 Core**：每个 Core 使用自己的建造者、组件对象、账号和数据目录。各 Core 可使用相同的组件 ID，独立停止。

宿主要在 Core 中主动发消息时，把通知交给自己的插件。在插件构造时传入 Go channel，并登记下面的后台发送循环。使用可达的会话 SID，例如 `mybot:private:123456`；也可以把收到的 `c.Session()` 保存为目标。

```go
import (
	"context"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func registerNotifications(p *sdk.Plugin, sid string, notices <-chan string) {
	p.OnActivated(func(ctx context.Context) {
		for {
			select {
			case <-ctx.Done():
				return
			case text, ok := <-notices:
				if !ok {
					return
				}
				if err := send.Text(ctx, sid, text); err != nil {
					slog.Error("send notification", "error", err)
				}
			}
		}
	})
}
```

### 开启 WebUI

在建造者上加 `Listen("127.0.0.1:7650")`。准备页面资源时，选择以下一种方式：

- 已构建配套 WebUI 时，在 `Start` 前调用 `WebUI(os.DirFS("dist"))`（`dist` 根目录包含 `index.html`）：

```go
package main

import (
	"context"
	"os"

	"github.com/AlonaBot/AlonaBot/embedded"
	"github.com/AlonaBot/AlonaBot/sdk"
)

func startWithWebUI(ctx context.Context, plugin *sdk.Plugin) (*embedded.Core, error) {
	return embedded.New().
		DataDir("./bot-data").
		BaseURL("https://example.com/bot").
		Listen("127.0.0.1:7650").
		WebUI(os.DirFS("dist")).
		Plugin(plugin).
		Start(ctx)
}
```
- 使用官方 WebUI 归档时，将与 Core 配套的归档保存为当前目录的 `webui.tar.gz`。创建或更新 `./bot-data/core_config.json`，添加以下字段，保留已有设置。CLI 用磁盘上的 `base_url` 设置请求 Host，用 `--admin-url` 指定实际连接的回环地址。

  ```json
  {
    "base_url": "https://example.com"
  }
  ```

  Core 启动后，在同一工作目录执行：

  ```sh
  alonabot plugin install ./webui.tar.gz --yes --data-dir ./bot-data --admin-url http://127.0.0.1:7650
  alonabot plugin enable alonabot-webui-admin --data-dir ./bot-data --admin-url http://127.0.0.1:7650
  ```

为 `https://example.com/` 配置反向代理，保留请求的 Host 和路径。将 `/bot/` 下的请求交给宿主服务，由已有挂载处理组件路由和媒体。将 WebUI 的其余路径转发到 `http://127.0.0.1:7650`，包括根路径、静态资源、`/api/`、`/plugins/` 和 `/plugin-pages/`。登录要求浏览器的协议、主机和端口与代码中的 `BaseURL` 一致。

代理配置完成后，在 `https://example.com/` 打开 WebUI。用 `alonabot admin token show --data-dir ./bot-data` 读取管理 token 并登录。

## 普通 Go 构建的组件资源

用 `alonabot build` 构建宿主包时，`sdk.NewPlugin()` 自动使用工程资源。以下方式适用于普通 Go 构建。

选择一种方式提供组件资源：

- `sdk.NewPlugin()`：使用缺省 ID、名称和版本。插件 ID 取包路径末段，按包构建的 `main` 取主 module 路径末段；按文件名运行时显式填写 ID。
- `sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-notify"})`：在代码里指定稳定的 ID，也可填写 `Name`、`Version`、`ConfigSchema`、`I18n` 和 `Assets`。
- `sdk.NewPlugin(component.FromFS(files))`：从包含 `plugin.yaml` 的 `fs.FS` 根目录读取现有工程资源。

例如，用 `component.Metadata` 直接在代码中声明元数据，或用 `component.FromFS` 通过 `go:embed` 加载工程中的 `plugin.yaml`、`i18n` 与 `assets`：

```go
package plugin

import (
	"embed"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
)

//go:embed plugin.yaml
var files embed.FS

func NewFromFS() *sdk.Plugin {
	return sdk.NewPlugin(component.FromFS(files))
}

func NewInline(schemaJSON []byte) *sdk.Plugin {
	return sdk.NewPlugin(component.Metadata{
		ID:           "alonabot-plugin-notify",
		Name:         "Notify",
		Version:      "1.0.0",
		ConfigSchema: schemaJSON,
	})
}
```

Adapter 使用同一种资源对象传入 `adapter.NewRegistry[I](platform, metadata)`；省略资源时组件 ID 为 `alonabot-adapter-<平台>`，`ConfigSchema` 对应账号设置。Core 将 `Assets` 布置到组件受管目录，通过 `component.PackageDir(ctx)` 下的 `assets/` 读取；CLI 注入的工程资源优先：

```go
package myadapter

import (
	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/component"
)

func NewRegistry(accountSchema []byte) *adapter.Registry[*MyInstance] {
	return adapter.NewRegistry[*MyInstance]("myplatform", component.Metadata{
		ID:           "alonabot-adapter-myplatform",
		Name:         "My Platform",
		Version:      "1.0.0",
		ConfigSchema: accountSchema,
	})
}
```

声明了[插件页面](../advanced/http.md#插件页面与页面套件)时用 `component.FromFS`，将页面目录与 `plugin.yaml` 一起嵌入，例如 `//go:embed plugin.yaml web`。

普通 Go 构建会从类型推导 RPC 和工具 Schema，命令的标量参数名缺省为 `arg1` 等。要固定参数名并接收剩余原文，在参数结构体中给 `Tail string` 字段标注 `arg:"tail,raw"`。
