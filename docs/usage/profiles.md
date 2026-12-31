---
title: 配置文件（Profile）
description: 按机器人账号或会话覆盖插件设置、会话访问与工具策略。
---

**配置文件（Profile）**决定一个会话的访问规则、回复方式、工具策略和组件开关。每个 Profile 可以为各个组件选择**配置方案（Preset）**。例如，两个群可以共用 Agent 的模型与人格，同时保留各自的工具策略。

## 创建与分配

新账号自动继承系统默认配置。点击账号卡片中的**会话配置**，即可在账号设置中管理会话。配置文件指派会自动保存，修改连接参数后需点击**保存账号设置**。如需跨账号管理，在**配置文件 → 使用范围**中选择账号。按名称或 SID 搜索会话，指定配置文件或恢复继承账号配置。列表中尚未出现的会话可以手动填写完整 SID。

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

## 共用或拆分配置方案 {#presets}

1. 在 WebUI 的**插件**页打开组件配置，选择**配置方案 → 新建方案**，或复制已有方案。填写名称，修改标有「可覆盖」的字段并保存。全局字段在默认方案中修改。
2. 在**配置文件**页选择目标 Profile，为该组件选中已保存的方案。要让其他 Profile 共用设置，给它们选择同一方案。
3. 编辑前查看共用这个方案的 Profile。只想改一个 Profile 时，先复制方案并把该 Profile 切换到副本。删除命名方案后，所有引用它的 Profile 都改用默认方案。

对非 `default` Profile 执行 `profile set` 会修改已绑定的方案。尚未绑定时，Core 会创建并绑定一个方案。`profile unset` 移除字段覆盖，让该项继承基础值。

## 解析优先级

事件到达或主动发送时，Core 按从高到低的顺序解析当前会话生效的 Profile，修改后从下一次调用立即生效，无需重启组件：

1. 单独指派给该聊天会话 SID 的 Profile。
2. 指派给该 Adapter 实例的 Profile。
3. 全局 `default` Profile。

Core 选中一个 Profile 后，按组件读取绑定的方案。默认方案使用组件基础配置，命名方案只覆盖 Schema 标有 `"profile": true` 的字段，其余字段继承基础配置。

完整的存储归属与配置解析说明见[状态归属、存储与配置解析](../internals/storage-and-state.md)。

## 在会话中停用插件

在 WebUI 中打开目标 Profile，可以关闭指定插件。使用该 Profile 的会话内：

- 该插件的命令不可用，文本匹配与事件 Handler 均跳过。
- 插件的定时任务以及被其他插件调用的服务仍照常运行。

## 会话访问控制

在 WebUI 的**配置文件 → 平台与消息**中选择会话访问模式（或通过管理 API `GET`/`PUT /api/v1/profiles/{id}/session-access` 读写）：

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

## 工具与操作策略

在 `default` 上配置的工具与平台动作策略作为全局覆盖，其他 Profile 可保存各自的覆盖。平台动作在 WebUI 的**配置文件 → 工具**中按平台、动作和版本列出；对于已绑定到特定平台账号或会话的非 `default` Profile，界面会自动只展示已绑定平台的动作（若残留其他平台的历史覆盖，会提示一键清理）。运行时 Core 始终按当前会话所属的 Adapter 实例与会话类型隔离平台动作；启用 Agent 前的权限核对要求见 [Agent 工具调用与确认](agent.md#工具调用与确认)。

## 插件开发者

如需在插件 Schema 中为字段声明 `"profile": true` 并在代码里区分 `c.Config()` 与 `p.Config()`，见[高级配置与 Profile 覆盖](../advanced/config.md)。
