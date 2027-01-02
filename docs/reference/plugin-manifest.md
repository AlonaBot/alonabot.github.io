---
title: plugin.yaml 参考
description: 组件清单 plugin.yaml 的全部字段、缺省值与适用组件。
---

`plugin.yaml` 放在工程根目录，声明组件的身份、页面和运行要求。插件、Adapter、Agent 和 WebUI 共用这一格式。

```yaml title="plugin.yaml"
id: alonabot-plugin-todo
name: To-do List
version: 1.0.0
source: github.com/yourname/alonabot-plugin-todo
role: plugin
description: Keep a to-do list in chat
author: Your Name
icon: assets/icons/todo.svg
```

写了未知字段，或在某类组件中写了不适用的字段，`alonabot check` 都会报错并指出字段名。

## 基本信息

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `id` | 是 | 组件的唯一标识，见[组件 ID](#组件-id) |
| `name` | 是 | 显示名称 |
| `version` | 是 | 版本号，遵循 [SemVer](https://semver.org/lang/zh-CN/)，不带 `v` |
| `source` | 是 | 源码仓库，例如 `github.com/owner/repo` |
| `role` | 否 | 组件类型：`plugin`（缺省）、`adapter`、`agent`、`webui` |
| `description` | 否 | 一句话介绍 |
| `author` | 否 | 作者 |
| `icon` | 否 | 组件图标，工程内的 `.svg`、`.png` 或 `.webp` 文件，见[组件图标](../advanced/publish.md#组件图标) |

WebUI 直接显示这里的名称和介绍。聊天中的命令列表可以按用户语言显示，译文写在 `i18n/<语言>.json` 的 `metadata` 中：

```json title="i18n/zh-CN.json"
{ "metadata": { "name": "待办清单", "description": "在聊天里记待办" } }
```

### 组件 ID

公开发布的组件按类型使用固定前缀：`alonabot-plugin-`、`alonabot-adapter-`、`alonabot-agent-`、`alonabot-webui-`。前缀必须与 `role` 一致，后面用小写字母开头，可含小写字母、数字和 `-`。

ID 也是配置和数据的归属标识，发布后不要修改。

## 组件自带技能 {#skills}

插件、适配器和 Agent 会自动打包 `skills/<目录>/SKILL.md` 及配套文件。要改用其他目录，在 `plugin.yaml` 中声明相对于工程根目录的路径。该目录必须存在。请将密钥、符号链接和无关文件移出技能目录。

```yaml
skills: resources/skills
```

`resources/skills/recap/SKILL.md`

```markdown
---
name: recap
description: Summarize decisions and owners from the conversation.
adapters: [onebot11, my-custom-adapter]
---
List each decision with its owner. Mark missing owners as unknown.
```

省略 `adapters` 时适用于所有平台。填写时使用非空的适配器 ID 列表，支持第三方 ID。当前适配器匹配其中任意一项即可。用户自行安装的技能同样遵循这套规则。

## 页面

`pages` 声明显示在 WebUI 中的页面，适用于插件、Adapter 和 Agent：

```yaml title="plugin.yaml"
pages:
  dir: web
  items:
    - {id: home, title: To-do, icon: assets/todo.svg}
    - {id: history, title: History, entry: history.html}
```

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `pages.dir` | 是 | 页面目录，相对工程根 |
| `pages.items` | 是 | 页面列表，至少一项，按此顺序显示 |
| `pages.items[].id` | 是 | 页面标识，组件内唯一 |
| `pages.items[].title` | 是 | 英文标题 |
| `pages.items[].entry` | 否 | 页面文件，相对 `dir`，缺省 `index.html` |
| `pages.items[].icon` | 否 | 图标文件，相对 `dir` |

从声明页面到调用接口的完整步骤见[网页与 HTTP 接口](../advanced/http.md#插件页面与页面套件)。

## 运行平台

`platforms` 限定组件能在哪些系统上运行，省略时不限制：

```yaml title="plugin.yaml"
platforms: [windows, linux/x64, macos/aarch64]
```

只写系统名时包含该系统的全部架构，写成 `系统/架构` 时只匹配这一种。

| 部分 | 可用值 |
| --- | --- |
| 系统 | `linux`、`windows`、`darwin`（或 `macos`） |
| 架构 | `amd64`（或 `x64`、`x86_64`）、`arm64`（或 `aarch64`） |

Windows 只支持 `amd64`。打包、安装、启动、更新和回退时都会检查，不匹配则拒绝执行。

## 依赖与推荐

### 依赖其他插件

`plugin_dependencies` 适用于插件和 Agent：

```yaml title="plugin.yaml"
plugin_dependencies:
  - plugin_id: alonabot-plugin-notes
    min_version: 1.2.0
    required: true
```

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `plugin_id` | 是 | 依赖的插件 ID，同一个插件只写一次 |
| `min_version` | 否 | 最低版本，省略时不限 |
| `required` | 否 | 缺省 `false`。为 `true` 时，依赖未安装、未启用或版本过低都会阻止组件启用；为 `false` 时只记录警告 |

### 推荐 Adapter

`adapters` 告诉用户插件适合搭配哪些平台，不影响启用，也不限制插件接收的消息：

```yaml title="plugin.yaml"
adapters:
  - telegram
  - qq:
      source: github.com/example/qq
      version: "^1.2.0"
```

只写平台标识时推荐该平台的任意 Adapter。需要指定某个实现时，`source` 和 `version` 都要填写，`version` 是 SemVer 范围。

## 运行方式

| 字段 | 适用组件 | 缺省值 | 含义 |
| --- | --- | --- | --- |
| `sleep_capable` | 插件、Agent | `true` | 是否允许空闲时休眠。需要常驻时写 `false`，见[休眠](../develop/rules.md#休眠) |
| `prepare_effects` | 插件、Agent | 自动判断 | 只能写 `external`，表示使用外部数据库等不受框架回滚保护的数据，见[数据](../develop/rules.md#数据) |

## 特定类型的字段

| 字段 | 适用组件 | 含义 |
| --- | --- | --- |
| `adapter_id` | Adapter，必填 | 平台标识，例如 `telegram`。用于 `core_config.json` 的 `adapters` 分组和用户 ID 的前缀 |
| `assets` | WebUI，必填 | 静态文件目录，相对工程根 |
| `admin_api_min_major`、`admin_api_max_major` | WebUI，必填 | 兼容的管理接口版本范围，见[管理 API](admin-api.md) |

## 自动生成的字段

安装包内的 `plugin.yaml` 比工程里的多一些字段，由 `alonabot pack` 写入，**不能写在工程中**：`manifest_version`、`protocol_min_major`、`protocol_max_major`、`required_capabilities`、`os`、`arch`、`entrypoint`、`migration_mode`。

## 路径写法

`icon`、`assets` 和 `pages` 中的路径都用 `/` 分隔，不能是绝对路径，也不能包含 `.`、`..` 或反斜杠。
