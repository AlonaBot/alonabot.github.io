---
title: 平台接入
description: 选择 Adapter，将机器人接入聊天平台。
---

Adapter 负责平台连接与消息转换，插件通过统一 SDK 处理命令和事件。

| 平台 | Adapter | 配置 |
| --- | --- | --- |
| Telegram | alonabot-adapter-telegram | [机器人 token 与连接方式](telegram.md) |
| OneBot 11 | alonabot-adapter-onebot11 | [WebSocket 与访问令牌](onebot11.md) |
| 自定义平台 | 自行开发或安装社区 Adapter | [编写 Adapter](../develop/adapter.md) |

只需要收发消息或接收 Webhook 时，见[独立运行 Adapter](../tutorial/standalone-adapter.md)。

## 本地开发

没有配置平台账号时，在终端执行 `alonabot run` 会开启终端对话；已配置账号时可加 `--console` 强制开启。输入 `#编号` 点击按钮，消息编辑会显示为带 `(edited)` 的新行：

```sh
alonabot run . --console
```

```text
> /poll
Pick one:
[1] Coffee  [2] Tea
> #1
You picked Coffee. (edited)
```

## 查询账号能力

通过 CLI 查看正在运行的账号及其操作目录：

```sh
alonabot adapter instance list
alonabot adapter actions main
```

操作目录包含输入 Schema，联调步骤见[Adapter](../develop/adapter.md)。

官方 QQ Adapter 见 [AlonaBot/alonabot-adapter-qq](https://github.com/AlonaBot/alonabot-adapter-qq)，账号接入按该仓库 README 配置。
