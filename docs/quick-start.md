---
title: 快速上手
description: 安装 CLI，创建插件，在终端里和它对话。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

创建一个回复 `/hello` 的插件，在终端里直接和它对话。

CLI 和组件 SDK 均使用 AlonaBot `v0.7.0`。部署方法见[安装指南](usage/install.md)。

## 1. 安装 CLI

安装 [Go](https://go.dev/dl/) 1.27.1 或更高版本，运行 `go env GOPATH` 查看 Go 工作目录，并将 `<GOPATH>/bin` 加入系统 `PATH`。

```sh
go install github.com/AlonaBot/AlonaBot/cmd/alonabot@v0.7.0
```

检查已安装二进制的模块版本，`mod` 行应显示 `v0.7.0`：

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

## 2. 创建插件

在已有 Go module 之外创建工程。CLI 会给新模块写入与自身版本一致的 SDK 依赖，并运行 `go mod tidy`。

```sh
alonabot init alonabot-plugin-hello
cd alonabot-plugin-hello
```

目录名就是插件的 ID。生成的工程里已经有一个 `/hello` 命令：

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

## 3. 热开发运行

```sh
alonabot run --reload
```

开发时推荐使用 `--reload`：保存代码后，CLI 会自动重新编译并重启插件。

Core 启动后出现 `> ` 提示符，直接输入消息：

```text
> /hello
Hello AlonaBot
```

这就是你的插件在回复。保持进程运行，继续修改代码；结束开发时按 Ctrl-C 退出。

## 4. 改一改

保持 `alonabot run --reload` 运行，把 `plugin.go` 里的 Handler 改成：

```go
	p.Command("hello").Description("Show a greeting").Handle(func(c *sdk.CommandContext) error {
		return c.Reply("Hello from my first plugin!")
	})
```

保存后插件自动重新编译并重启，再输入一次：

```text
> /hello
Hello from my first plugin!
```

代码写错时，终端会显示编译器的报错，旧版本的插件继续运行，改对之后自动换上新版本。

## 接下来

- [教程](tutorial/project.md)从这个工程出发，做一个待办清单插件，依次讲命令参数、回复、配置、存数据、多轮对话和测试。
- 想马上接到真实平台，看[接入 Telegram](platforms/development.md)。
