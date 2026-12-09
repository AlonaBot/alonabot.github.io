---
title: 架构
description: Core 和各组件怎么配合，数据放在哪里。
---

这一页说明 Core 与各组件如何配合，以及排查问题时该看哪些数据。

import ArchitectureDiagram from "@site/static/img/diagrams/architecture.svg";
import MessageJourney from "@site/src/components/MessageJourney";

## 一个 Core，多个组件

<div className="doc-diagram-scroll"><ArchitectureDiagram className="doc-diagram" /></div>

- **Core 负责托管账号的消息路由。**
- **Native 组件缺省以独立进程运行**，由 Core 启动；组件之间的调用经过 Core。同进程用法见下文。
- **WebUI 提供管理页面与可选的后台进程**，由 Core 提供，通过 Core 的管理接口工作。

## 为什么每个插件一个进程

- **互不影响。** 一个插件崩溃，其他插件和 Core 照常运行，Core 会自动重启它。
- **依赖隔离。** 两个插件可以用同一个库的不同版本。
- **可以单独更新。** 更新一个插件时，其他插件不用停。
- **按进程排查故障。** 分别查看各插件的内存占用和错误。

## 一条消息的经过

用户在 Telegram 里发了 `/todo add buy milk`：

<MessageJourney />

点击步骤可跳到对应阶段，进度条可以拖动。每一步下方标出负责的主仓库包。

## 数据放在哪里

数据目录（缺省 `data/`）里：

| 路径 | 内容 | 谁管 |
| --- | --- | --- |
| `core_config.json` | Core 的设置 | 你和 Core |
| `state.sqlite` | 装了哪些组件、各自的版本、权限设置等 | Core |
| `core.lock` | 保证同一个数据目录只运行一个 Core | Core |
| `plugins/<ID>/` | 插件配置与受管数据库 | 插件（数据库由框架代管） |
| `plugin_data/<ID>/` | 插件自管文件 | 插件 |
| `logs/` | 日志文件 | Core |

插件的数据库虽然由框架创建和备份，但里面的内容只有这个插件自己读写。Core 和其他插件不碰。

## 安全边界

- **插件是受信任的代码。** 它是普通的程序，和 Core 用同一个系统用户运行，能做这个用户能做的任何事。进程隔离用于减少故障影响。请只安装信任的插件。
- **插件的网页是不受信任的。** 插件页面在浏览器的沙箱里显示，拿不到管理界面的登录信息。
- **平台用户是不受信任的。** 谁是管理员由 Core 根据平台确认的身份判断。

## 同进程模式

`alonabot run` 将开发组件作为独立进程启动。通过 `embedded.New()` 登记的组件和 Core 在同一个 Go 进程中运行，`plugintest` 也在进程内加载插件。两种运行入口都可启用终端对话。数据目录里安装的原生组件由 Core 作为独立进程启动。

用 [嵌入与独立运行](../tutorial/embedded.md) 在 `main` 里启动机器人，或让现有 Go 应用管理 Core 的生命周期。随宿主编译的组件由宿主更新。
