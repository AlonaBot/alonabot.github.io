---
title: 配置
description: 声明配置项，在代码里读取，保存密钥。
---

配置是留给机器人主人调整的选项。这一页给待办清单加一个「每人最多几条」的上限。

## 声明配置项

配置项写在 `plugin_config_schema.json` 里，一个键是一项：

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

`description` 显示在管理界面的表单里，用英文写；`default` 是没有设置时的值。

`"profile": true` 允许在[配置方案](../usage/profiles.md#presets)中设置不同上限。两个群分别绑定上限为 20 和 50 的方案时，同一段 `c.Config().Int("limit")` 会读到各自的值。

## 读取

沿用[命令与参数](commands.md)中的 `AddArgs`，在处理函数里用 `c.Config()` 读取上限：

```go
	todo.Command("add").Description("Add a to-do item").
		Handle(func(c *sdk.CommandContext, args AddArgs) error {
			limit := c.Config().Int("limit")
			return c.Reply(fmt.Sprintf("Added: %s (limit %d)", args.Text, limit))
		})
```

```text
> /todo add buy milk
Added: buy milk (limit 20)
```

换成分组的限额后，只取一个值可以写点分路径，需要一起使用的字段可以绑定到结构体。例如，把上面的 `limit` 换成：

```json title="plugin_config_schema.json"
{
  "limits": {
    "type": "object",
    "items": {
      "per_user": { "type": "int", "default": 20 },
      "per_chat": { "type": "int", "default": 100 }
    }
  }
}
```

Handler 里用 `c.Config().Int("limits.per_user")` 就能取到每人的上限，默认是 `20`。要一次读出两项：

```go
var limits struct {
    PerUser int
    PerChat int
}
if err := c.Config().Object("limits").Bind(&limits); err != nil {
    return err
}
return c.Reply(fmt.Sprintf("Per user: %d, per chat: %d", limits.PerUser, limits.PerChat))
```

`Object("limits")` 把读取起点移到该对象下，`PerUser` 对应 `per_user`。结构体可以省略不用的字段。标签、列表和模板的写法见[结构体绑定](../advanced/config.md#bind)。下文继续使用原来的 `limit`。

## 修改配置的值

开发时，配置的值放在 `data/plugins/alonabot-plugin-todo/config.json`：

```json title="data/plugins/alonabot-plugin-todo/config.json"
{ "limit": 3 }
```

保存后插件自动重启：

```text
> /todo add buy milk
Added: buy milk (limit 3)
```

正式部署后，机器人主人在 WebUI 的插件页面里填表单修改。插件第一次成功启动后，配置也会导出到数据目录下的 `plugins/<插件 ID>/config.json`（密钥项只保存引用），直接改文件后执行 `alonabot plugin reload <插件 ID>` 生效。

删掉或改名后留下的旧配置项，WebUI 会列出来，机器人主人可以一键清理。

## 配置项的类型

| `type` | 读取方法 | 说明 |
| --- | --- | --- |
| `string` | `String(key)` | 单行文字 |
| `text` | `String(key)` | 多行文字 |
| `int` | `Int(key)` | 整数，返回 `int64` |
| `float` | `Float(key)` | 浮点数 |
| `bool` | `Bool(key)` | 开关 |
| `list` | `Strings(key)` | 一组文字 |
| `object` | `Object(key)` | 一组子配置项，再用同样的方法读里面的值 |

直接读取未声明的路径，或用错方法（如对 `int` 用 `String`）会触发 panic，错误里包含字段路径。`Bind` 遇到这类错误会返回 `error`，目标结构体保持原值。

某个开关打开后才显示相关字段时，给字段加 `condition`，例如 `"condition": { "notify": true }`，规则见[条件显示](../reference/config-schema.md#条件显示)。

每一项还可以写的属性，以及列表、下拉选项、模板等更多类型，见[配置项参考](../reference/config-schema.md)。

## 密钥

API 密钥这类不能泄露的值，加上 `"secret": true`：

```json title="plugin_config_schema.json"
{
  "limit": { "type": "int", "description": "Maximum items per user", "default": 20, "profile": true },
  "api_key": { "type": "string", "description": "API key", "secret": true }
}
```

`c.Config().String("api_key")` 读取原值。WebUI 默认遮挡密钥，已登录的用户可以[在表单中查看原值](../usage/webui.md#saved-secrets)。诊断信息导出时默认遮盖密钥。密钥项不能写 `default`。

不要把密钥写进日志或错误信息。

## 在启动时读取

Handler 之外（比如启动时要用配置建立连接），用 `p.Config()`：

```go
	p.OnStart(func(ctx context.Context) error {
		slog.Info("todo plugin starting", "limit", p.Config().Int("limit"))
		return nil
	})
```

`OnStart` 在插件每次启动时执行一次，见[生命周期回调](../advanced/hooks.md#lifecycle-callbacks)。`p.Config()` 从 `OnStart` 起可用，在 `OnConfigLoad` 里或更早调用会 panic。

## 翻译配置项的说明

```json title="i18n/zh-CN.json"
{
  "config": {
    "limit": { "description": "每人最多几条待办" },
    "api_key": { "description": "API 密钥" }
  }
}
```

## 热更新配置

Handler 直接读取的字段可以声明 `"reload":"hot"`，并在 `New` 中登记 `OnConfigChanged`。以下沿用已创建的插件 `p`，Go 代码导入 `sdk/config`：

```json title="plugin_config_schema.json"
{ "limit": { "type": "int", "default": 20, "profile": true, "reload": "hot" } }
```

```go
p.OnConfigChanged(func(ctx context.Context, change config.Change) error {
    var next struct{ Limit int }
    if err := change.New.Bind(&next); err != nil {
        return err
    }
    // 如果已有资源依赖上限，在这里用 next.Limit 更新。
    return nil
})
```

`config.Change` 包含 `Old`、`New`、`ChangedPaths`、`PreviousRevision` 和 `Revision`。需要更新运行资源时从 `change.New` 读取；回调报错时保留旧运行态，成功后 SDK 发布新快照。在途 Handler 沿用冻结的配置。

`Bind` 不会保留目标指针。配置变更后，在回调或下一次 Handler 中重新绑定。`p.Config()` 读基础值，`c.Config()` 包含当前[配置文件覆盖](../usage/profiles.md)。保存的子插件视图在每次绑定时读取一次当前基础配置；上次绑定得到的子视图仍指向旧快照。

需要动态选项、自定义配置页或高级绑定时，见[高级配置与动态选项](../advanced/config.md)。

字段默认策略为 `restart`。在 WebUI 点击保存后立即应用。一次提交的字段全为 `hot` 时执行一次热更新回调；混合变化通过重启共同生效。显式 `alonabot plugin reload` 仍走候选代次流程。

管理员命令可用 `p.UpdateConfig(c).Set("limit", 50).Apply()` 修改当前方案，调用方需要处理返回的错误。示例见[在代码中保存配置](../advanced/config.md#update-config)。

下一页：[存储数据](storage.md)。
