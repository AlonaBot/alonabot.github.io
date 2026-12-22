---
title: Quick start
description: Install the CLI, create a plugin, and chat with it in the terminal.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Create a plugin that replies to `/hello` and talk to it in the terminal.

Use AlonaBot `v0.6.0` for both the CLI and component SDK. See [Installation](usage/install.md) for deployment.

## 1. Install the CLI

Install [Go](https://go.dev/dl/) 1.27.1 or later, run `go env GOPATH` to find your Go workspace, and add `<GOPATH>/bin` to `PATH`.

```sh
go install github.com/AlonaBot/AlonaBot/cmd/alonabot@v0.6.0
```

Check the installed binary’s module version; the `mod` line should show `v0.6.0`:

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
go version -m "$(command -v alonabot)"
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
go version -m (Get-Command alonabot).Source
```

</TabItem>
</Tabs>

## 2. Create a plugin

Create the project outside any existing Go module. The CLI adds its own SDK version to the new module and runs `go mod tidy`.

```sh
alonabot init alonabot-plugin-hello
cd alonabot-plugin-hello
```

The directory name becomes the plugin ID. The generated project already includes a `/hello` command:

```go title="plugin.go"
package plugin

import "github.com/AlonaBot/AlonaBot/sdk"

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	p.Command("hello").Description("Show a greeting").Menu().Handle(func(c *sdk.CommandContext) error {
		return c.Reply("Hello AlonaBot")
	})
	return p
}
```

## 3. Run with hot reload

```sh
alonabot run --reload
```

Use `--reload` during development: saving code automatically recompiles and restarts the plugin.

When Core shows the `> ` prompt, enter a message:

```text
> /hello
Hello AlonaBot
```

The reply comes from your plugin. Keep the process running while you edit; press Ctrl-C when finished.

## 4. Make a change

Keep `alonabot run --reload` running and change the Handler in `plugin.go` to:

```go
	p.Command("hello").Description("Show a greeting").Handle(func(c *sdk.CommandContext) error {
		return c.Reply("Hello from my first plugin!")
	})
```

Saving recompiles and restarts the plugin automatically. Try the command again:

```text
> /hello
Hello from my first plugin!
```

If compilation fails, the terminal displays the compiler error and the previous plugin keeps running. Fixing the code loads the new version automatically.

## Next steps

- The [tutorial](tutorial/project.md) builds a todo plugin from this project, covering arguments, replies, configuration, storage, conversations, and tests.
- To try a real platform, see [Platform development](platforms/development.md).
