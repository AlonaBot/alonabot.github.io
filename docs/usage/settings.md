---
title: 设置
description: core_config.json 里的每一项。
---

Core 的设置都在数据目录下的 `core_config.json` 里。第一次启动时自动生成。大部分设置可以在 WebUI 里改，这一页说明直接编辑文件时每一项的含义。

```json title="core_config.json"
{
  "listen": "127.0.0.1:7650",
  "base_url": "http://127.0.0.1:7650",
  "admins": ["telegram:123456789"],
  "command_prefixes": ["/"],
  "default_locale": "zh-CN",
  "adapters": {
    "telegram": {
      "instances": {
        "main": { "token": "${TELEGRAM_BOT_TOKEN}" }
      }
    }
  }
}
```

手动修改后重启 Core 生效。

## 全部设置

| 键 | 缺省值 | 含义 |
| --- | --- | --- |
| `listen` | `127.0.0.1:7650` | 监听的地址和端口 |
| `base_url` | `http://127.0.0.1:7650` | 别人访问管理界面用的地址 |
| `trusted_proxies` | 空 | 反向代理的地址，见[通过域名访问](#通过域名访问) |
| `admins` | 空 | 机器人管理员，见下 |
| `command_prefixes` | `["/"]` | 命令的前缀 |
| `default_locale` | `en-US` | 机器人回复的缺省语言 |
| `proxy` | 空 | 访问外网用的代理 |
| `adapters` | 空 | 平台账号，见下 |
| `reply` | 见下 | 回复的方式 |
| `direct_secret_reveal` | `false` | 在 WebUI 查看密钥原值时，是否省去再次输入管理 token。开启后，任何已登录管理界面的人都能看到全部密钥 |
| `render.enabled` | `false` | 是否启用 HTML 渲染服务，见下 |
| `render.endpoint` | 空 | 渲染服务 HTTP(S) 基址 |
| `render.token` | 空 | 渲染服务 Bearer 令牌，支持 `${变量名}` |
| `log.message_content` | `true` | 摘要中显示消息文字；`false` 改为显示字数 |
| `log.level` | `info` | 日志详细程度：`debug`、`info`、`warn`、`error`、`critical` |
| `log.sources` | 空 | 单独设置某个组件的日志级别，见[日志级别与文件](#日志级别与文件) |
| `log.format` | `text` | 终端日志格式：`text` 或 `json` |
| `log.file.enabled` | `true` | 是否写日志文件 |
| `log.file.max_age_days` | `30` | 日志文件保留天数 |
| `log.file.max_size` | `100MiB` | 单个日志文件的大小上限，达到后写入新文件 |
| `log.file.max_total` | `1GiB` | 全部日志文件的总大小上限，超出时从最旧的开始删除 |
| `log.capture_context` | `true` | 是否记录 Agent 执行上下文正文，见下 |
| `log.capture_response` | `true` | 是否记录模型回复与推理正文 |
| `log.capture_tools` | `true` | 是否记录工具参数、结果、投递正文与预览 |
| `log.execution_max_age_days` | `30` | 执行记录元数据保留天数 |
| `log.body_max_age_days` | `7` | 执行记录正文保留天数 |
| `log.preview_max_age_days` | `7` | 执行记录媒体预览保留天数 |
| `sleep.mode` | `component_idle` | 是否让空闲的插件暂时退出以节省内存，见[节省内存](#节省内存) |
| `sleep.idle_timeout` | `15m` | 空闲多久后退出 |
| `sleep.plugins` | 空 | 单独设置某个插件：`never` 表示不退出，或填写时长（如 `1h`） |

## 机器人管理员

```json
{ "admins": ["telegram:123456789", "onebot11:10001"] }
```

每一项是「平台:用户 ID」。不知道自己的 ID 时，给机器人发 `/whoami`，把它回复的内容填进来。

管理员能使用插件里限定管理员的命令。这和登录 WebUI 用的管理 token 是两回事。

## 命令前缀

```json
{ "command_prefixes": ["/", "!"] }
```

这样 `/help` 和 `!help` 都有效。想不带前缀直接说 `help`，写 `[""]`。

## 平台账号

```json
{
  "adapters": {
    "telegram": {
      "default_instance": "main",
      "instances": {
        "main":   { "token": "${TG_MAIN_TOKEN}" },
        "backup": { "token": "${TG_BACKUP_TOKEN}" }
      }
    }
  }
}
```

`adapters` 下面按平台分组，每个平台可以有多个账号。`main`、`backup` 是你起的名字，只能用字母、数字、`_`、`-`，所有平台里不能重名。

每个账号里填什么由平台决定，见 [Telegram](../platforms/telegram.md)、[OneBot 11](../platforms/onebot11.md)。

`default_instance` 是插件主动发消息又没指定账号时用的那个。只有一个账号时不用写。

同一平台装了多个 Adapter 时，用 `package` 指定由哪个组件连接这些账号，例如 `"package": "alonabot-adapter-telegram"`。通过 WebUI 添加账号时会自动填写。

## 用环境变量

任何字符串值都可以写成 `${变量名}`，启动时从环境变量读取。适合 token 这类不想写在文件里的内容：

```json
{ "token": "${TELEGRAM_BOT_TOKEN}" }
```

环境变量不存在时，这一项按没填处理。

## 回复方式

`mention_sender`、`quote` 和 `prefix` 只作用于命令的首条配置回复。普通 Agent 对话、消息事件回复和流式输出仍按 `forward_threshold` 处理长消息。

```json
{
  "reply": {
    "mention_sender": false,
    "quote": false,
    "prefix": "",
    "forward_threshold": 0,
    "command_denied": false
  }
}
```

| 键 | 含义 |
| --- | --- |
| `mention_sender` | 回复时 @ 发消息的人 |
| `quote` | 回复时引用原消息 |
| `prefix` | 命令首条回复前的文字 |
| `forward_threshold` | 回复超过多少字时改用合并转发，0 表示不用 |
| `command_denied` | 命令因权限不足或已停用而没有执行时，是否回复提示。群聊中可能刷屏 |

## 渲染服务

需要通过 `sdk/render` 将 HTML、Markdown 或模板渲染为图片时，配置 [htmlrender](https://github.com/AlonaBot/htmlrender) 服务地址和凭据：

```json
{
  "render": {
    "enabled": true,
    "endpoint": "http://127.0.0.1:8999",
    "token": "${RENDER_TOKEN}"
  }
}
```

| 键 | 缺省值 | 含义 |
| --- | --- | --- |
| `enabled` | `false` | 启用渲染服务；仅切换开关时保留已保存的地址和令牌 |
| `endpoint` | 空 | Core 和组件进程均可访问的 HTTP(S) 基址，不能含用户名、密码、查询参数或片段 |
| `token` | 空 | 服务鉴权令牌，支持 `${变量名}`；服务未开启鉴权时留空 |

也可以在 WebUI 设置页或通过[管理 API](../reference/admin-api.md#渲染服务)修改、检查受限渲染能力并执行试渲染，新设置在下一次渲染时立即生效。

## 日志级别与文件

```json
{
  "log": {
    "level": "info",
    "sources": { "alonabot-plugin-todo": "debug" },
    "file": { "max_size": "100MiB", "max_total": "1GiB", "max_age_days": 30 }
  }
}
```

- `sources` 的键是组件 ID，值为 `level` 的任意级别、`off`（不记录）或 `inherit`（跟随 `level`）。
- 文件大小的单位用 `B`、`KiB`、`MiB` 或 `GiB`。`max_size` 不能大于 `max_total`。

## 执行记录与分级保留

Agent 执行记录的采集开关和分级保留天数配置在 `log` 下：

```json
{
  "log": {
    "capture_context": true,
    "capture_response": true,
    "capture_tools": true,
    "execution_max_age_days": 30,
    "body_max_age_days": 7,
    "preview_max_age_days": 7
  }
}
```

| 键 | 缺省值 | 含义 |
| --- | --- | --- |
| `capture_context` | `true` | 记录 `body.context`（输入、历史、系统提示词、人格与插件注入） |
| `capture_response` | `true` | 记录 `body.response`、推理过程 `reasoning` 与完整候选 `candidate` |
| `capture_tools` | `true` | 记录 `body.arguments`、工具结果 `result`、投递正文 `delivery`、已确认正文 `confirmed` 与媒体预览 `preview` |
| `execution_max_age_days` | `30` | 执行记录元数据的保留天数（正整数） |
| `body_max_age_days` | `7` | 执行记录正文的保留天数（正整数） |
| `preview_max_age_days` | `7` | 媒体预览的保留天数（正整数） |

- 请求快照 `body.request` 与错误详情 `error` 仅在三项采集开关同时为 `true` 时保留；`status`、`error_code`、回退原因等机器字段和模型用量统计始终保留。
- 正文和预览到期后仅清空内容，执行记录本身保留至 `execution_max_age_days` 到期。
- 通过[管理 API](../reference/admin-api.md#日志追踪执行记录与模型用量)修改时，采集开关和保留天数立即生效，缩短保留天数会立即清理过期内容，清理后无法恢复。直接改文件则重启后生效。

## 清理日志与缓存 {#storage}

打开 WebUI 的**系统设置 → 日志与缓存存储**，查看每项占用。先备份需要保留的诊断资料，再点击**清理**并确认。

| 项目 | 清理范围 |
| --- | --- |
| 运行日志文件 | 按日轮转的日志及追踪库中的日志索引 |
| 调用追踪与执行记录库 | 已结束的调用及执行记录，保留运行中的调用 |
| 构建缓存 | Core 数据目录中的构建缓存和安装暂存文件。待构建或安装结束后再操作 |

清理结果显示释放的空间。自动化脚本见[存储管理 API](../reference/admin-api.md#storage)。

## 代理

```json
{ "proxy": "http://127.0.0.1:7890" }
```

支持 `http`、`https`、`socks5`。设置后 Core 和所有插件访问外网都走这个代理。

## 通过域名访问

管理界面缺省只能从本机访问。要通过域名公开，前面放一个提供 HTTPS 的反向代理（Nginx、Caddy 等），然后：

```json
{
  "listen": "0.0.0.0:7650",
  "base_url": "https://bot.example.com",
  "trusted_proxies": ["127.0.0.1/32"]
}
```

- `base_url` 填用户在浏览器里输入的地址。
- `trusted_proxies` 填反向代理的地址。
- 监听非本机地址时，`base_url` 必须是 `https`，或者配置了 `trusted_proxies`，否则 Core 拒绝启动。这是为了防止管理 token 在网络上明文传输。

## 节省内存

```json
{ "sleep": { "mode": "component_idle", "idle_timeout": "15m" } }
```

缺省的 `component_idle` 让一段时间没有被用到的插件退出，下次有消息需要它时自动启动，第一条消息会慢一点。设为 `always_on` 后，所有插件一直运行。

不是所有插件都支持，有后台任务的插件会一直运行。想让某个插件永远不退出：

```json
{ "sleep": { "mode": "component_idle", "plugins": { "alonabot-plugin-todo": "never" } } }
```

运行中查看与调整单个插件的休眠策略（立即生效）见[休眠策略](manage.md#休眠策略)。

## 文件写错了

- 不是合法的 JSON：Core 拒绝启动，并指出出错的行列。
- 某一项的值不对（比如该填数字的地方填了文字）：那一项用缺省值，日志里有一条说明，其他设置不受影响。

## 下载设置

在 `core_config.json` 顶层（或 WebUI 的**设置**页）配置组件和源码构建所需的下载地址：

```json title="core_config.json"
{
  "github_api_base": "https://api-mirror.example",
  "github_download_prefix": "https://proxy.example/",
  "go_download_base": "https://golang.google.cn/dl/",
  "goproxy": "https://goproxy.cn,direct"
}
```

| 键 | 缺省值 | 用途 |
| --- | --- | --- |
| `github_api_base` | 空（官方 API） | GitHub API 基址（决定 Release 归档摘要的信任根，仅填可信反代） |
| `github_download_prefix` | 空（直连） | 拼接在原始 GitHub 归档 URL 前的镜像前缀（保留所需末尾斜线） |
| `go_download_base` | `https://go.dev/dl/` | 源码构建下载 Go 工具链的 HTTPS 基址，须以 `/` 结尾 |
| `goproxy` | `https://proxy.golang.org,direct` | 源码构建使用的 Go module 代理 |

从 GitHub 源码安装时选择分支、标签或提交。Core 优先使用 `PATH` 中的 Go 1.21 或更高版本和已有缓存。找不到可用的 Go 时，Core 将工具链下载到数据目录。
