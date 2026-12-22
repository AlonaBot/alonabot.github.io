---
title: 在平台上联调插件
description: 把开发中的插件接到真实的 Telegram 机器人上。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

用已配置的 Telegram 账号运行待办插件，验证真实消息并继续热开发。

从自己的 Go 程序启动 Core 来联调平台，见[嵌入与独立运行](../tutorial/embedded.md)。

## CLI 准备

准备 [CLI](../quick-start.md) 与 Go 1.27.1，编译并运行插件。

继续在待办插件工程目录操作，沿用该工程的 `./data`。在同级目录准备与 Core `v0.6.0` 配套（支持组件协议 3）的 Telegram Adapter `v0.6.0` 源码，待办插件同样使用 SDK `v0.6.0`。

## 1. 申请机器人

在 Telegram 里找 [@BotFather](https://t.me/BotFather)，发送 `/newbot`，按提示起名。完成后它会给你一串 token，形如 `123456:ABC-DEF...`。

## 2. 写进设置

Core 的设置在 `data/core_config.json`，运行过一次 `alonabot run` 就会生成。在里面加上 `adapters`：

```json title="data/core_config.json"
{
  "adapters": {
    "telegram": {
      "package": "alonabot-adapter-telegram",
      "instances": {
        "main": { "token": "${TELEGRAM_BOT_TOKEN}" }
      }
    }
  }
}
```

文件里已有的其他内容保留，只加 `adapters` 这一段。`main` 是你给这个机器人账号起的名字。`${TELEGRAM_BOT_TOKEN}` 表示从环境变量读取，这样 token 不用写在文件里。

## 3. 运行

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
export TELEGRAM_BOT_TOKEN="123456:ABC-DEF..."
alonabot run . ../alonabot-adapter-telegram
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
$env:TELEGRAM_BOT_TOKEN = "123456:ABC-DEF..."
alonabot run . ../alonabot-adapter-telegram
```

</TabItem>
</Tabs>

CLI 编译并加载指定的 Telegram Adapter，按设置启动账号。设置了平台账号后，终端对话默认关闭。

在 Telegram 里给你的机器人发 `/todo add buy milk`，会收到 `Added: buy milk`。修改代码后同样自动重新加载。

:::tip 连不上 Telegram？
在 `core_config.json` 里设置代理，并让这个账号使用它：

```json
{
  "proxy": "http://127.0.0.1:7890",
  "adapters": {
    "telegram": {
      "instances": {
        "main": { "token": "${TELEGRAM_BOT_TOKEN}", "proxy_mode": "core" }
      }
    }
  }
}
```
:::

## 4. 把自己设为管理员

使用 `permission.Admin` 的命令需要发送者的 Telegram 用户 ID。若通过 Builtin 插件的 `/whoami` 查询，请加载用同一份 SDK 构建的 Builtin。用户标识格式如下：

```text
telegram:123456789
```

把它加到 `core_config.json` 的 `admins` 里：

```json
{
  "admins": ["telegram:123456789"]
}
```

保存后立即生效，不用重启。

## 同时保留终端对话

想一边连着 Telegram 一边在终端里试，加上 `--console`：

```sh
alonabot run . ../alonabot-adapter-telegram --console
```

## 用第三方 Adapter 联调插件

通过源码仓库安装第三方 Adapter，确认来源后执行安装。假设热开发的插件在 `./my-plugin`，先在终端一启动开发用 Core：

```sh
alonabot run ./my-plugin --data-dir ./qq-dev-data --log-level debug
```

在同一工作目录打开终端二，设置本次启动生成的管理 token，安装 Adapter 并创建账号（替换成实际仓库地址、组件 ID 与账号配置文件）：

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
export ALONABOT_ADMIN_TOKEN="这次启动的管理 token"

# 先查看首次信任提示，再确认安装
alonabot plugin install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data
alonabot plugin install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data --yes

# 创建账号时自动绑定组件、启用 Adapter 并启动账号
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-dev-data
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
$env:ALONABOT_ADMIN_TOKEN = "这次启动的管理 token"

# 先查看首次信任提示，再确认安装
alonabot plugin install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data
alonabot plugin install --source author/alonabot-adapter-qq --data-dir ./qq-dev-data --yes

# 创建账号时自动绑定组件、启用 Adapter 并启动账号
alonabot adapter instance create alonabot-adapter-qq qq-main --config ./qq-account.json --data-dir ./qq-dev-data
```

</TabItem>
</Tabs>

保存 `./my-plugin` 中的代码会自动重新编译并重启；已安装的 Adapter 沿用安装版本。热开发 Adapter 本身见[从第三方源码调试](../develop/adapter.md#从第三方源码调试)。

## 不同平台的差别

你的代码不用改，但各平台支持的功能不一样。比如有的平台不能编辑已发出的消息。在不支持的平台上调用对应功能会返回错误，错误码是 `UNSUPPORTED`。通过[查询账号能力](index.md#查询账号能力)查看当前账号提供的操作。

到这里教程结束。接下来可以：

- 按需要翻阅「进阶」里的各页：[定时任务](../advanced/schedule.md)、[按钮](../advanced/buttons.md)、[调用大模型](../advanced/llm.md)等。
- 准备发布时看[打包与发布](../advanced/publish.md)。
- 部署到服务器看[安装](../usage/install.md)。
