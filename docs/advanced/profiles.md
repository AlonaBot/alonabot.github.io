---
title: 不同会话用不同配置
description: 让同一个配置项在不同的群里取不同的值。
---

**配置文件（profile）**保存一组配置覆盖值，可分配给机器人账号或会话。例如，工作群使用待办上限为 50 的 profile，闲聊群使用上限为 10 的 profile；未分配时使用 `default`。

## 声明可按会话覆盖的配置项

在允许按会话变化的配置项上加 `"profile": true`。

```json title="plugin_config_schema.json"
{
  "limit": {
    "type": "int",
    "description": "Maximum items per user",
    "default": 20,
    "profile": true
  }
}
```

代码不用改。Handler 里的 `c.Config().Int("limit")` 会自动返回当前会话对应的值。

## 创建并分配 profile

在 WebUI 里操作，或者用命令行：

```sh
# 建立一个配置文件
alonabot profile create work

# 查看它的 ID
alonabot profile list

# 在这个配置文件里把 limit 设为 50
alonabot profile set <ID> alonabot-plugin-todo limit 50

# 让机器人账号 main 所在的某个群使用它
alonabot profile assign <ID> 'main:group:-100123456'
```

之后那个群里每人最多 50 条，其他群仍然是 20 条。

决定一个会话用哪个配置文件的顺序：

1. 单独指定给这个会话的。
2. 指定给这个机器人账号的。
3. `default`。

在 `default` 上设置的工具与操作策略就是全局覆盖；其他 profile 可以保存各自的覆盖。

平台动作在「配置文件 → 工具」显示为单独的操作项，支持按平台、动作和版本调整默认允许的策略。权限设置与启用前要检查的动作类型见 [Agent 工具调用与确认](../usage/agent.md#工具调用与确认)。

## 哪些配置项适合标记

适合：每次处理消息时才读取的值。上限、开关、回复的风格、使用哪个模型。

不适合：

- **启动时读取的值**。数据库地址、后台任务的间隔。它们在 `OnStart` 里用 `p.Config()` 读取，那时还没有「当前会话」，读到的永远是基础值。
- **密钥**。`"secret": true` 的配置项不能标记。

## c.Config 和 p.Config 的区别

| 写法 | 在哪用 | 读到的值 |
| --- | --- | --- |
| `c.Config()` | Handler 里 | 当前会话的配置文件覆盖之后的值 |
| `p.Config()` | 启动回调、后台协程 | 基础值，不受配置文件影响 |

一次调用里 `c.Config()` 的值不会变。机器人主人中途改了设置，从下一条消息开始生效。

## 在某个会话里停用插件

机器人主人还可以在配置文件里关掉某个插件。关掉后，使用这个配置文件的会话里：

- 插件的命令不可用，文本匹配和事件 Handler 不会被调用。
- 定时任务、被其他插件调用的服务照常工作。

这不需要插件做任何事。

## 消息归档 {#message-archive}

每个 Profile（含 `default`）独立控制归档，默认关闭。**开启后，所有已安装插件都能读取该归档。** 开启前请确认信任这些插件，再核对该 Profile 分配到的账号和会话。

用管理 API `GET /api/v2/profiles/{id}/history` 查看策略，用 `PUT` 向同一路径提交完整策略。例如，开启归档并为每个会话最多保留一万条消息：

```json
{"enabled": true, "days": 30, "per_session": 10000}
```

`days` 省略或为零时保留 30 天，`per_session` 省略或为零时不限条数。两个上限取先达到者。Core 在 `history.sqlite` 中记录收发消息及编辑，撤回后只保留删除标记。插件用 [sdk/history](services.md#message-history) 查询。

## 会话访问

在 WebUI 的配置文件中打开「平台与消息」，选择会话访问模式：

| 模式 | 作用 |
| --- | --- |
| 全部 | 所有会话可用 |
| 只允许所选会话 | 仅列表中的完整会话 SID 可用 |
| 屏蔽所选会话 | 拒绝列表内的会话 |

规则同时应用于命令、Agent、事件与发送。会话列表按完整 SID 匹配，话题用带 `#话题ID` 的 SID 单独配置。
