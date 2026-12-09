---
title: CLI 参考
description: alonabot 命令的全部子命令和参数。
---

使用 `alonabot --version` 查看版本与构建日期，子命令加 `--help` 查看参数。

## 开发

### alonabot init

```sh
alonabot init [目录]
```

在空目录里创建组件工程。不写目录时用当前目录。

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--role` | `plugin` | 组件类型：`plugin`、`adapter`、`agent`、`webui` |
| `--id` | 目录名 | 组件 ID |
| `--adapter-id` | 组件 ID | 平台标识，只用于 Adapter |
| `--module` | 目录名 | Go module 路径。在已有的 Go module 里创建时不新建 |

在已有的 Go module 里创建时，CLI 沿用其 `go.mod`。创建新模块时，通过标签安装的 CLI 会写入自身版本作为 SDK 依赖，并运行 `go mod tidy`。从未打标签的源码构建的 CLI 会提示你选择 SDK 版本。按标签安装 CLI 的命令见[快速上手](../quick-start.md)。

### alonabot run

```sh
alonabot run [目录...]
```

启动 Core。给出组件工程的目录时，同时编译并运行它们；不给目录而当前目录是组件工程时，运行当前目录。只打 `alonabot` 不带子命令效果相同。

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--data-dir` | `data` | 数据目录。同一个目录同时只能运行一个 Core |
| `--console` | 自动 | 终端对话。在终端里运行且没有配置任何平台账号时自动打开；`--console` 强制打开，`--console=false` 关闭 |
| `--reload` | 有开发目录时开启 | 代码变化后自动重新编译并重启对应的组件。`--reload=false` 关闭 |
| `--listen` | 设置文件里的值 | 这一次运行使用的监听地址 |
| `--log-level` | `info` | 屏幕上显示的日志级别。终端对话打开时缺省只显示 `warn` 及以上 |
| `--log-format` | `text` | `text` 或 `json` |
| `--stdio` | 关闭 | 开发组件和 Core 之间改用标准输入输出通信，一般不需要 |

终端对话里：

| 输入 | 效果 |
| --- | --- |
| 任意文字 | 作为私聊消息发给机器人，你的身份是 `console:local`，是机器人管理员 |
| `#编号` | 点击最近一条消息下面对应编号的按钮 |

开发运行时：

- 自动重载每 500 毫秒检查一次源码、`//go:embed` 资源、`go.mod`、`go.sum`、`plugin.yaml`、配置 Schema 和 `i18n/`，跳过数据目录、`vendor`、`testdata` 和以 `.`、`_` 开头的目录。间隔可以用 `--args DEV_RELOAD_POLL=1s` 修改。
- 编译失败时保留旧版本继续运行；只改了组件的 `config.json` 时只重启这个组件，只改了某个平台账号的设置时只重启这个账号。
- 组件的配置在数据目录的 `plugins/<组件 ID>/config.json`，数据库是同目录的 `dev.sqlite`，重启后保留。
- `role: webui` 的工程直接用 `assets` 目录提供页面，改了文件刷新浏览器就能看到，不用重新编译。
- `--stdio` 对这一次运行的所有独立进程组件都生效，包括已安装的组件。

### alonabot check

```sh
alonabot check [目录]
```

检查工程：`plugin.yaml`、配置项声明、语言文件、Handler 的写法。不产生任何文件。

### alonabot build

```sh
alonabot build [目录]
```

使用与工程 SDK 配套的 CLI。

- 目录含 `plugin.yaml` 时，生成组件入口与资源后编译到工程的 `bin/`。
- 目录中没有 `plugin.yaml` 时，CLI 将直接导入 `embedded` 的 `main` 包识别为库模式应用，扫描依赖中含 `plugin.yaml` 的组件，输出 `bin/<目录名>`。也可以用普通 `go build` 编译应用，见[嵌入与独立运行](../tutorial/embedded.md)。

| 参数 | 含义 |
| --- | --- |
| `--out` | 输出目录 |
| `--goos`、`--goarch` | 目标系统和架构，缺省是当前机器 |
| `--tags` | Go build tags，逗号分隔 |

### alonabot test

```sh
alonabot test [目录]
```

编译组件并执行离线准备检查。消息与生命周期验证使用 `go test`，见[测试](../tutorial/testing.md)。

它在全新的临时数据目录里完成真实的握手、准备、注册、激活和停止，报告注册的命令；任一步失败都以非零状态退出。

### alonabot pack

```sh
alonabot pack [目录]
```

生成组件平台归档，见[打包与发布](../advanced/publish.md)。

| 参数 | 含义 |
| --- | --- |
| `--target` | 目标平台，如 `linux/amd64`，可以写多次。缺省是当前机器 |
| `--out` | 输出目录 |
| `--tags` | Go build tags |

归档名是 `<组件 ID>-<版本>-<系统>-<架构>.tar.gz`；只有静态资源的 WebUI 生成一个 `<组件 ID>-<版本>-any.tar.gz`。

## 管理

在运行 Core 的主机或容器中执行以下命令。`--data-dir` 指定读取 `core_config.json` 和 `admin_token` 的目录。CLI 使用配置中的 `base_url` 设置请求 Host，缺省连接配置中的 `listen`。需要指定连接地址时，加 `--admin-url` 并填回环 URL。嵌入模式的示例见[开启 WebUI](../tutorial/embedded.md#开启-webui)。

### 组件

| 命令 | 作用 |
| --- | --- |
| `alonabot list` | 列出已安装的组件 |
| `alonabot install <文件或组件ID>` | 安装本地归档，或可执行文件旁 `packages/` 中的组件 |
| `alonabot install --source <owner/repo>` | 从 GitHub Release 安装 |
| `alonabot enable <ID>`、`disable <ID>` | 启用、停用 |
| `alonabot restart <ID>` | 重启 |
| `alonabot reload <ID>` | 让修改过的配置生效 |
| `alonabot update <ID>` | 更新到最新版本 |
| `alonabot rollback <ID> <代次ID>` | 恢复指定代次的程序、配置和数据库 |
| `alonabot pin <ID> <版本>` | 固定版本，之后 `update` 只接受这个版本 |
| `alonabot uninstall <ID>` | 卸载 |

| 参数 | 用于 | 含义 |
| --- | --- | --- |
| `--yes` | `install`、`disable`、`uninstall`、`update`、`rollback` | 确认执行。不加时只列出会受影响的内容 |
| `--replace` | `install` | 替换已安装的同类组件（Agent、WebUI 各只能有一个） |
| `--purge-data` | `uninstall` | 同时删除数据 |
| `--purge` | `uninstall` | 同时删除数据和配置 |

### 机器人管理员

| 命令 | 作用 |
| --- | --- |
| `alonabot admin list` | 列出 |
| `alonabot admin add <平台:用户ID>` | 添加 |
| `alonabot admin remove <平台:用户ID>` | 移除 |

### 平台账号

| 命令 | 作用 |
| --- | --- |
| `alonabot adapter instance create <组件ID> <账号名> [--config 文件]` | 添加账号 |
| `alonabot adapter instance start <账号名>`、`stop <账号名>` | 启动、停止 |
| `alonabot adapter instance delete <账号名>` | 删除 |
| `alonabot adapter instance list` | 查看账号及运行状态 |
| `alonabot adapter actions <账号名> [操作]` | 查询实时操作与输入 Schema |
| `alonabot adapter call <账号名> <操作> --params '{}'` | 调用账号操作 |
| `alonabot adapter call <操作> --to <SID> --params '{}'` | 调用会话操作 |

### 配置文件

见[不同会话用不同配置](../advanced/profiles.md)。

| 命令 | 作用 |
| --- | --- |
| `alonabot profile list` | 列出 |
| `alonabot profile create <名字> [--from ID]` | 新建，`--from` 复制已有的 |
| `alonabot profile rename <ID> <名字>` | 改名 |
| `alonabot profile delete <ID>` | 删除 |
| `alonabot profile assign <ID> <实例名或SID>` | 让账号或会话使用此配置文件 |
| `alonabot profile unassign <实例名或SID>` | 取消指派 |
| `alonabot profile set <ID> <插件ID> <配置项> <JSON值>` | 设置这个配置文件里的值 |
| `alonabot profile unset <ID> <插件ID> <配置项>` | 恢复为基础值 |

### 日志

| 命令 | 作用 |
| --- | --- |
| `alonabot logs` | 显示最近的日志 |
| `alonabot log-level` | 列出各组件的日志级别 |
| `alonabot log-level <ID> <级别>` | 设置。ID 写 `global` 表示全局 |

`logs` 的参数：

| 参数 | 含义 |
| --- | --- |
| `--follow` | 持续显示新日志 |
| `--source` | 只看某个组件 |
| `--level` | 只看这个级别及以上 |
| `--date` | 看某一天的，格式 `2026-11-18` |
| `--trace` | 只看某一次调用的 |

## 维护

### alonabot admin-token

| 命令 | 作用 |
| --- | --- |
| `alonabot admin-token show` | 读取持久保存的管理 token |
| `alonabot admin-token init` | 在启动 Core 之前生成管理 token |
| `alonabot admin-token reset` | 重新生成，旧的失效。需要先停止 Core |

都需要 `--data-dir`。

### alonabot diagnose

```sh
alonabot diagnose --data-dir <数据目录> -o diagnose.zip
```

导出诊断包。

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--since` | `24h` | 包含多久以内的日志 |
| `--no-logs`、`--no-settings`、`--no-components` | | 不包含对应的内容 |
| `--no-redact` | | 不遮盖密钥。导出的文件会包含明文密钥 |

### alonabot tune list

列出内部的调优参数（各种超时和上限）及当前的值。一般不需要改。要改时用 `--args`：

```sh
alonabot run --args REQUEST_TIMEOUT=60s
```
