---
title: 配置文件（Profile）
description: 按机器人账号或会话覆盖插件设置、会话访问、工具策略与消息归档。
---

**配置文件**（Profile）保存一组配置覆盖值，可分配给 Adapter 实例或单个聊天会话。未分配时使用 `default`。

## 创建与分配

可以在 WebUI 的**配置文件**页面操作，也可以通过 CLI 创建、设置并分配 Profile：

```sh
# 创建配置文件（可加 --from <ID> 复制已有配置）
alonabot profile create work

# 查看全部配置文件及 ID
alonabot profile list

# 在该配置文件中覆盖支持按会话配置的字段
alonabot profile set <ID> alonabot-plugin-todo limit 50

# 分配给机器人账号（实例）或指定聊天会话（SID）
alonabot profile assign <ID> main
alonabot profile assign <ID> "main:group:-100123456"
```

取消指派或恢复字段默认值：

```sh
alonabot profile unassign "main:group:-100123456"
alonabot profile unset <ID> alonabot-plugin-todo limit
```

## 解析优先级

事件到达或主动发送时，Core 按从高到低的顺序解析当前会话生效的 Profile，修改后从下一次调用立即生效，无需重启组件：

1. 单独指派给该聊天会话 SID 的 Profile。
2. 指派给该 Adapter 实例的 Profile。
3. 全局 `default` Profile。
4. Core 与组件的内置缺省值。

完整的存储归属与配置解析说明见[状态归属、存储与配置解析](../internals/storage-and-state.md)。

## 在会话中停用插件

在 WebUI 中打开目标 Profile，可以关闭指定插件。使用该 Profile 的会话内：

- 该插件的命令不可用，文本匹配与事件 Handler 均跳过。
- 插件的定时任务以及被其他插件调用的服务仍照常运行。

## 会话访问控制

在 WebUI 的**配置文件 → 平台与消息**中选择会话访问模式（或通过管理 API `GET`/`PUT /api/v2/profiles/{id}/session-access` 读写）：

| 模式 | 行为 |
| --- | --- |
| `all`（全部） | 允许所有会话（缺省） |
| `allow`（只允许所选会话） | 仅允许列表中的完整会话 SID；空列表拒绝全部 |
| `deny`（屏蔽所选会话） | 拒绝列表中的完整会话 SID；空列表允许全部 |

规则同时作用于命令、Agent、事件和主动发送。列表按完整 SID 精确匹配，私聊、群聊与话题分别配置（单次最多 1000 项）：

```json
{
  "mode": "allow",
  "sessions": [
    "main:private:123456789",
    "main:group:-100123456",
    "main:group:-100123456#42"
  ]
}
```

- 私聊：`main:private:123456789`
- 群聊：`main:group:-100123456`
- 群内话题（带 `#话题ID`）：`main:group:-100123456#42`

## 消息归档 {#message-archive}

每个 Profile（含 `default`）独立控制消息归档，默认关闭。Core 将收发消息及编辑存入 `history.sqlite`，撤回消息仅保留删除标记。

:::caution 归档读取权限
**开启后，所有已安装插件均可读取该 Profile 覆盖会话的归档记录。** 开启前请确认信任已安装插件，并核对该 Profile 分配到的实例与会话。
:::

使用管理 API `GET`/`PUT /api/v2/profiles/{id}/history` 查看或更新归档策略（`days` 省略或为 `0` 时保留 30 天，`per_session` 省略或为 `0` 时不限条数，两个上限取先达到者），详见[管理 API 参考](../reference/admin-api.md#消息归档策略)。插件查询归档的 SDK 用法见[消息归档与平台补拉](../advanced/history.md)。

## 工具与操作策略

在 `default` 上配置的工具与平台动作策略作为全局覆盖，其他 Profile 可保存各自的覆盖。平台动作在 WebUI 的**配置文件 → 工具**中按平台、动作和版本列出；启用 Agent 前的权限核对要求见 [Agent 工具调用与确认](agent.md#工具调用与确认)。

## 插件开发者

如需在插件 Schema 中为字段声明 `"profile": true` 并在代码里区分 `c.Config()` 与 `p.Config()`，见[高级配置与 Profile 覆盖](../advanced/config.md)。
