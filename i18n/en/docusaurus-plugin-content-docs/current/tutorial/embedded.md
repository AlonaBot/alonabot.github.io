---
title: Embedding and standalone operation
description: Start a bot from a Go main package or run Core inside an existing application.
---

| What you want to do | Entry point |
| --- | --- |
| Try a plugin locally or deploy a bot as one executable | [`Run()`](#run-a-bot-from-main) |
| Let an existing Go app manage Core's lifecycle and HTTP | [`Start(ctx)`](#embed-core-in-a-go-application) |
| Receive and send messages or alerts on one account | [Run an adapter on its own](standalone-adapter.md) |

## Run a bot from main

Use Go 1.27.5 or newer. Save this as `main.go` in a Go module and pin Core with `go get github.com/AlonaBot/AlonaBot@v0.8.0`.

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

Enter `/hello` in the terminal. After receiving `Hello!`, press Ctrl-C to exit. `Run` handles SIGINT and SIGTERM, opens the management listener and defaults to `data/` in the working directory. For deployment, compile with `go build` and omit `Console()` if you do not need terminal chat. To scan component projects and inject their resources into the build, see [alonabot build](../reference/cli.md#alonabot-build).

## Embed Core in a Go application

Check host dependencies before linking Core. Core uses `modernc.org/sqlite`. Linking it with `github.com/glebarez/go-sqlite` registers the `sqlite` driver twice. For GORM, you can use `github.com/libtnb/sqlite`, which shares Core's driver. A standalone bot using `sdk/adapter` brings in neither Core nor SQLite.

Add this function to an existing HTTP service. It uses the official Telegram adapter. The host constructs `plugin` and supplies its configuration as `values` and its component ID as `pluginID`. Pass Telegram account settings as `account`, for example `map[string]any{"token": token}`. Set `BaseURL` to your public URL and `Admin` to your platform user ID. Start each bot account on only one node.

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

- **HTTP.** Match the path in `BaseURL` to the mount prefix so Core can generate media and callback URLs. Preserve the public Host through any reverse proxy because Core checks the hostname. `Handler()` serves public plugin routes, platform callbacks, and media. Endpoints that require a management session return 401. For the management API or plugin pages, open a management listener with `Listen("127.0.0.1:7650")` on the builder. Use the hostname from `BaseURL` for this listener too.
- **Shutdown.** Create the startup context with `context.WithCancel`. On shutdown, call `cancel()` and check the error returned by `core.Wait()`. Core cleans up resources that started if startup fails.
- **Host and logs.** The host owns signals and terminal input with `Start`. Core leaves the default `slog`, environment, working directory, and process memory limit alone. With `Start(ctx)`, the host handles plain `slog` calls directly. Forwarded component logs retain the component ID and call association. Embedded startup disables file logs and call tracing. Component communication still uses random loopback ports. An uncaught panic in an in-process plugin exits the host. Install the plugin as a separate component for process isolation.
- **Proxy.** Core's `proxy` setting applies to that Core and the component processes it launches. Each in-process component decides whether to read the host's proxy environment. The Telegram account above connects directly by default. To use the host proxy, set `"proxy_mode": "core"` in `account` and set `HTTPS_PROXY` before starting the host.
- **Data and configuration.** Receive cursors, jobs, conversation history, and plugin KV live in `DataDir`. If omitted, Core uses a temporary directory and removes it after shutdown. A plugin can receive the host's database in its constructor. `Instance` and `PluginConfig` apply only to components registered on the same builder. They replace the effective account and plugin configuration objects, which the management UI displays read-only with secrets masked. These overrides and the administrators added with `Admin` stay in memory. Configure installed components through the data directory or management UI.
- **Multiple Cores.** Use a separate builder, component objects, accounts, and data directory for each Core. Component IDs may be reused across Cores. Each Core stops independently.

To send a notification from the host through Core, pass a Go channel to your plugin and register the send loop below. Use a reachable session SID such as `mybot:private:123456`, or save `c.Session()` from an incoming message.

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

### Enable WebUI

Add `Listen("127.0.0.1:7650")` to the builder and choose one way to provide page assets:

- If you have a matching WebUI build, call `WebUI(os.DirFS("dist"))` before `Start` (`dist` must contain `index.html` at its root):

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
- To install the official WebUI archive, save the archive that matches Core as `webui.tar.gz` in the working directory. Create or update `./bot-data/core_config.json` with this field, keeping any existing settings. The CLI uses the saved `base_url` for the request Host and `--admin-url` for the loopback connection address.

  ```json
  {
    "base_url": "https://example.com"
  }
  ```

  After Core starts, run these commands from the same working directory:

  ```sh
  alonabot plugin install ./webui.tar.gz --yes --data-dir ./bot-data --admin-url http://127.0.0.1:7650
  alonabot plugin enable alonabot-webui-admin --data-dir ./bot-data --admin-url http://127.0.0.1:7650
  ```

Set up an HTTPS reverse proxy for `https://example.com/` that preserves the request Host and path. Route requests under `/bot/` to the host app, where the existing mount handles component routes and media. Forward the remaining WebUI paths to `http://127.0.0.1:7650`, including the root, static assets, `/api/`, `/plugins/`, and `/plugin-pages/`. Browser login requires the scheme, host, and port from the `BaseURL` set in code.

Once the proxy is ready, open WebUI at `https://example.com/`. Read the management token with `alonabot admin token show --data-dir ./bot-data` and use it to sign in.

## Component resources in ordinary Go builds

Use `alonabot build` on the host package to include project resources automatically with `sdk.NewPlugin()`. The options below apply to plain Go builds.

Choose how to supply component resources.

- `sdk.NewPlugin()`: Use the default ID, name, and version. The plugin ID uses the last part of its package path, or the main module path for a `main` package. Set an explicit ID when running Go files by name.
- `sdk.NewPlugin(component.Metadata{ID: "alonabot-plugin-notify"})`: Set a stable ID in code. You can also set `Name`, `Version`, `ConfigSchema`, `I18n`, and `Assets`.
- `sdk.NewPlugin(component.FromFS(files))`: Load project resources from an `fs.FS` with `plugin.yaml` at its root.

Declare metadata inline with `component.Metadata`, or load `plugin.yaml`, schemas, translations, and assets via `go:embed` with `component.FromFS`:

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

`adapter.NewRegistry[I](platform, metadata)` accepts the same metadata type (default ID `alonabot-adapter-<platform>`, with `ConfigSchema` describing account settings). Core stages `Assets` under `assets/` inside `component.PackageDir(ctx)`; CLI-injected project resources take precedence:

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

To ship [plugin pages](../advanced/http.md#plugin-pages-and-page-kit), use `component.FromFS` and embed the page directory with `plugin.yaml`, for example `//go:embed plugin.yaml web`.

Ordinary Go builds infer RPC and tool schemas from Go types. Scalar command parameters default to names such as `arg1`. To fix the parameter name and capture the remaining text, declare a `Tail string` field tagged `arg:"tail,raw"` in the argument struct.
