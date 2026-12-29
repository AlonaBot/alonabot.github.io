---
title: CLI 参考
description: alonabot 命令的全部子命令、参数与常用示例。
---

使用 `alonabot --version` 查看版本与构建日期，任意子命令加 `--help` 查看参数。命令在 `alonabot --help` 中分为三层：**Core Commands**（未分层，专归 Core 运行与维护）、**Management Commands**（按领域分层：`plugin`/`component`、`adapter`、`profile`）与 **Development Commands**（保留在顶层的开发脚手架命令）。

## Core 命令

### alonabot run

启动 Core；给出组件工程目录时同时编译并热运行它们，不给目录且当前目录是组件工程时运行当前目录。直接运行 `alonabot`（不带子命令）会显示帮助菜单。

```sh
# 启用终端对话热开发当前目录的组件，并自定义重载轮询间隔
alonabot run . --data-dir ./dev-data --log-level debug --args DEV_RELOAD_POLL=1s

# 仅以服务模式运行生产数据目录
alonabot run --data-dir ./data --console=false
```

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--data-dir` | `data` | 数据目录；同一目录同时只能运行一个 Core |
| `--console` | 自动 | 终端对话；终端运行且未配置平台账号时自动开启，`--console` 强制打开，`--console=false` 关闭 |
| `--reload` | 有开发目录时开启 | 代码变更后自动重编译并重启对应组件，`--reload=false` 关闭 |
| `--listen` | 设置文件中的值 | 本次运行使用的监听地址 |
| `--log-level` | `info` | 控制台日志级别；开启终端对话时缺省仅显示 `warn` 及以上 |
| `--log-format` | `text` | `text` 或 `json` |
| `--stdio` | 关闭 | 所有独立进程组件改用标准输入输出通信 |
| `--args` | 空 | 覆盖内部调优参数，如 `--args DEV_RELOAD_POLL=1s` |

交互终端（TTY）下，终端对话输出紧凑就绪摘要（监听地址、已激活组件数与日志级别），支持富文本实体、多行按钮、媒体卡片与引用预览，并遵循 `NO_COLOR`；非 TTY 管道下保持纯文本输出。直接输入文字以管理员 `console:local` 发送私聊，输入 `#编号` 点击最近一条消息下的对应按钮。开发运行时每 500 毫秒轮询源码、`//go:embed` 资源、`go.mod`、`go.sum`、`plugin.yaml`、配置 Schema 与 `i18n/`（跳过数据目录、`vendor`、`testdata` 及 `.`/`_` 开头目录），编译失败保留旧版本运行；`role: webui` 直接提供 `assets/` 静态文件，刷新浏览器即可生效。

### Core 生命周期与自更新

在运行 Core 的主机或容器内执行。`--data-dir` 指定读取 `core_config.json` 与 `admin_token` 的目录（缺省 `data`）；CLI 以 `base_url` 作为请求 `Host`，缺省连接 `listen`，需要显式指定本机回环地址时加 `--admin-url`。

```sh
alonabot status
alonabot update --wait
alonabot update 0.8.0 --wait
alonabot update --status
alonabot restart
alonabot shutdown --yes
```

| 命令 | 作用 |
| --- | --- |
| `alonabot status` | 查询 Core 版本、运行环境与生命周期能力（重启、停机、自更新） |
| `alonabot update [版本]` | 触发在线 Core 自更新；`--status` 仅查看当前升级状态，`--wait` 轮询至重启交接或失败 |
| `alonabot restart` | 优雅重启运行中的 Core 进程 |
| `alonabot shutdown --yes` | 优雅停止运行中的 Core 进程（必须显式传 `--yes`） |

### 日志

```sh
alonabot logs --follow
alonabot logs --source alonabot-plugin-todo --level warn
alonabot logs --date 2026-11-18 --trace 01234567
alonabot logs level
alonabot logs level alonabot-plugin-todo debug
alonabot logs level global info
```

| 命令 | 作用 |
| --- | --- |
| `alonabot logs` | 读取近期、历史或实时日志（`--follow`、`--source`、`--level`、`--date YYYY-MM-DD`、`--trace`） |
| `alonabot logs level [ID] [级别]` | 查看或设置日志级别；`ID` 写 `global` 表示全局 |

### 管理员与凭据

```sh
alonabot admin list
alonabot admin add telegram:123456789
alonabot admin remove telegram:123456789
alonabot admin token init --data-dir ./data
alonabot admin token show --data-dir ./data
alonabot admin token reset --data-dir ./data
```

| 命令 | 作用 |
| --- | --- |
| `alonabot admin list` | 列出所有机器人管理员 |
| `alonabot admin add <平台:用户ID>` | 添加管理员 |
| `alonabot admin remove <平台:用户ID>` | 移除管理员 |
| `alonabot admin token show` | 读取持久保存的管理 token（Core 运行时可用） |
| `alonabot admin token init [--if-missing]` | 在启动 Core 前初始化管理 token（须先停止 Core） |
| `alonabot admin token reset` | 重新生成并使旧 token 与现有会话失效（须先停止 Core） |

### alonabot diagnose

导出诊断包（Core 停止时同样可用）：

```sh
alonabot diagnose --data-dir ./data --since 48h -o diagnose.zip
```

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--since` | `24h` | 包含的日志时间范围 |
| `--no-logs`、`--no-settings`、`--no-components` | | 排除对应内容 |
| `--no-redact` | | 不遮盖密钥（导出文件将包含明文密钥） |

### alonabot tune list

列出内部调优参数（超时与上限）及当前值，按需通过 `alonabot run --args` 覆盖：

```sh
alonabot tune list
alonabot run --args REQUEST_TIMEOUT=60s
```

## 管理命令

管理命令均连接本地运行中的 Core，支持 `--data-dir` 与 `--admin-url`。

### 组件（`plugin` / `component`）

`alonabot plugin` 管理已安装的插件、Adapter、Agent 与 WebUI，**`alonabot component` 与之完全等价互为别名**。

```sh
alonabot plugin list
alonabot plugin install --source AlonaBot/alonabot-webui --yes
alonabot plugin enable alonabot-webui-admin
alonabot plugin pin alonabot-plugin-todo 1.2.0
alonabot plugin update alonabot-plugin-todo --yes
alonabot plugin rollback alonabot-plugin-todo <代次ID> --yes
```

| 命令 | 作用 |
| --- | --- |
| `alonabot plugin list` | 列出已安装的组件 |
| `alonabot plugin install <文件或组件ID>` | 安装本地归档，或可执行文件旁 `packages/` 中的组件 |
| `alonabot plugin install --source <owner/repo>` | 从 GitHub Release 安装（可附 `--github-api-base`、`--github-download-prefix`） |
| `alonabot plugin enable <ID>`、`disable <ID>` | 启用、停用 |
| `alonabot plugin restart <ID>`、`reload <ID>` | 重启进程 / 让修改过的配置生效 |
| `alonabot plugin update <ID>` | 更新到最新版本 |
| `alonabot plugin rollback <ID> <代次ID>` | 恢复指定代次的程序、配置和受管数据库 |
| `alonabot plugin pin <ID> [版本]` | 固定精确 SemVer 版本；省略版本解除固定 |
| `alonabot plugin uninstall <ID>` | 卸载 |

常用选项：`--yes`（确认执行，否则仅预览受影响对象）、`--replace`（`install` 替换同类 Agent/WebUI）、`--purge-data`（卸载并删数据）、`--purge`（卸载并删数据与配置）。

#### 休眠策略

查看或即时调整空闲插件/Agent 的休眠策略（详见[节省内存](../usage/settings.md#节省内存)）：

```sh
alonabot plugin sleep
alonabot plugin sleep alonabot-plugin-todo
alonabot plugin sleep alonabot-plugin-todo never
alonabot plugin sleep alonabot-plugin-todo 30m
alonabot plugin sleep alonabot-plugin-todo auto
```

| 命令 | 作用 |
| --- | --- |
| `alonabot plugin sleep` | 输出全局休眠设置及所有插件/Agent 的策略与运行态 |
| `alonabot plugin sleep <ID>` | 查看单个组件的策略与运行态 |
| `alonabot plugin sleep <ID> never` | 禁止该组件休眠 |
| `alonabot plugin sleep <ID> <时长>` | 设置自定义空闲时长（如 `30m`） |
| `alonabot plugin sleep <ID> auto` | 移除覆盖，恢复自动休眠判定 |

### 平台账号

```sh
alonabot adapter instance list
alonabot adapter instance create alonabot-adapter-telegram main --config tg.json
alonabot adapter instance stop main
alonabot adapter instance start main
alonabot adapter actions main
alonabot adapter call main get_me --params "{}"
alonabot adapter call get_chat --to "main:group:-100123456" --params-file params.json
```

| 命令 | 作用 |
| --- | --- |
| `alonabot adapter instance create <组件ID> <账号名> [--config 文件]` | 添加账号 |
| `alonabot adapter instance start <账号名>`、`stop <账号名>`、`delete <账号名>` | 启动、停止、删除 |
| `alonabot adapter instance list` | 查看账号及运行状态 |
| `alonabot adapter actions <账号名> [操作]` | 查询实时操作与输入 Schema |
| `alonabot adapter call <账号名> <操作> [--params JSON \| --params-file 文件]` | 调用账号级操作 |
| `alonabot adapter call <操作> --to "<SID>" [--params JSON \| --params-file 文件]` | 调用会话级操作 |

### 配置文件

用法见[配置文件（Profile）](../usage/profiles.md)。

```sh
alonabot profile list
alonabot profile create work --from default
alonabot profile rename <ID> office
alonabot profile set <ID> alonabot-plugin-todo limit 50
alonabot profile unset <ID> alonabot-plugin-todo limit
alonabot profile assign <ID> "main:group:-100123456"
alonabot profile unassign "main:group:-100123456"
alonabot profile delete <ID>
```

| 命令 | 作用 |
| --- | --- |
| `alonabot profile list` | 列出配置文件的 ID、名称和颜色 |
| `alonabot profile create <名字> [--from ID]` | 新建配置文件，可复制已有配置 |
| `alonabot profile rename <ID> <名字>` | 重命名 |
| `alonabot profile delete <ID>` | 删除 |
| `alonabot profile assign <ID> <实例名或SID>` | 指派给实例或会话 |
| `alonabot profile unassign <实例名或SID>` | 取消指派 |
| `alonabot profile set <ID> <插件ID> <配置项> <JSON值>` | 设置字段覆盖 |
| `alonabot profile unset <ID> <插件ID> <配置项>` | 移除覆盖并恢复基础值 |

`set` 和 `unset` 修改已绑定的[配置方案](../usage/profiles.md#presets)，所有共用该方案的 Profile 都会受到影响，包括 `default`。只有 `default` 未绑定命名方案时，命令才写入基础配置的待生效区，随后执行 `alonabot plugin reload <ID>` 应用。

## 开发命令

### alonabot init

在空目录里创建组件工程，省略目录时使用当前目录。

```sh
alonabot init my-plugin
alonabot init my-agent --role agent
alonabot init my-adapter --role adapter --adapter-id demo --module github.com/acme/my-adapter
```

| 参数 | 缺省值 | 含义 |
| --- | --- | --- |
| `--role` | `plugin` | 组件类型：`plugin`、`adapter`、`agent`、`webui` |
| `--id` | 目录名 | 组件 ID |
| `--adapter-id` | 组件 ID | 平台标识，仅用于 Adapter |
| `--module` | 目录名 | Go module 路径；在已有 Go module 内创建时沿用现有 `go.mod` |

`--role agent` 生成 Agent 入口 `agent.go`。

通过版本标签安装的 CLI 在新建模块时自动写入自身版本作为 SDK 依赖并运行 `go mod tidy`；从未打标签源码构建的 CLI 会提示手动指定 SDK 版本。按标签安装 CLI 见[快速上手](../quick-start.md)。

### alonabot check

检查工程的 `plugin.yaml`、配置项声明、语言文件与 Handler 写法，不生成文件。

```sh
alonabot check ./my-plugin
```

### alonabot build

使用与工程 SDK 配套的 CLI 编译组件或库模式应用。

```sh
alonabot build .
alonabot build . --goos linux --goarch amd64 --out ./dist
```

| 参数 | 含义 |
| --- | --- |
| `--out` | 输出目录（缺省 `<工程>/bin`） |
| `--goos`、`--goarch` | 目标系统与架构（缺省为当前机器） |
| `--tags` | 逗号分隔的 Go build tags |

含 `plugin.yaml` 时生成组件入口并编译到 `bin/`；否则将直接导入 `embedded` 的 `main` 包按库模式应用构建，见[嵌入与独立运行](../tutorial/embedded.md)。

### alonabot test

编译组件并在全新临时数据目录内执行真实的握手、准备、注册、激活与停止检查，报告注册的命令，任一步失败返回非零退出码。消息与生命周期测试使用 `go test`，见[测试](../tutorial/testing.md)。

```sh
alonabot test ./my-plugin
```

### alonabot pack

为目标平台生成组件归档，详见[打包与发布](../advanced/publish.md)。

```sh
alonabot pack . --target linux/amd64 --target darwin/arm64 --out ./dist
```

| 参数 | 含义 |
| --- | --- |
| `--target` | 目标平台（如 `linux/amd64`），可重复指定；缺省当前机器 |
| `--out` | 输出目录 |
| `--tags` | Go build tags |

归档命名为 `<组件ID>-<版本>-<系统>-<架构>.tar.gz`；纯静态 WebUI 生成 `<组件ID>-<版本>-any.tar.gz`。
