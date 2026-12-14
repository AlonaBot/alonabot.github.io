---
title: 权限与规则
description: 限制谁能用命令，以及在什么情况下才处理。
---

「谁能用」用权限控制，「什么情况下处理」用规则控制。

## 权限

```go
todo.Command("purge").Permission(permission.Admin).Handle(purge)
```

| 权限 | 谁有 |
| --- | --- |
| `permission.Anyone` | 任何人，包括平台无法确认身份的来源 |
| `permission.User` | 所有用户。命令和文本匹配不写权限时是这个 |
| `permission.Admin` | 机器人管理员，写在 Core 设置的 `admins` 里 |
| `permission.ChatAdmin` | 当前群的管理员或群主，由平台判断 |

用 `Or` 表示满足其一即可：

```go
todo.Command("purge").Permission(permission.Admin.Or(permission.ChatAdmin)).Handle(purge)
```

没有权限时 Handler 不会被调用，用户也不会收到提示。

### 给一组命令设权限

权限可以设在命令组上，组里的命令都继承它；命令自己再设的话以自己的为准：

```go
	admin := p.Group("todo-admin").Permission(permission.Admin)
	admin.Command("purge").Handle(purge)                          // 管理员
	admin.Command("stats").Permission(permission.User).Handle(stats)     // 所有用户
```

平台专属权限见 [Telegram SDK](../platforms/telegram-sdk.md) 与 [OneBot 11 SDK](../platforms/onebot11-sdk.md)。

### 在 Handler 里判断

同一个命令对不同身份做不同的事时，用 `c.Has`：

```go
func list(c *sdk.CommandContext) error {
	if c.Has(permission.Admin) {
		return c.Reply("All users' items: ...")
	}
	return c.Reply("Your items: ...")
}
```

### 机器人主人可以调整

机器人主人能在 WebUI 里改掉某个命令的权限，或者停用它，不需要你改代码。你在代码里写的是缺省值。

## 命令动态可用性

要让所有用户在私聊中使用 `/compact`，在群聊中只允许群管理员查看和使用它，在静态权限检查后用 `AvailableWhen` 进一步筛选：

```go
func registerCompact(p *sdk.Plugin) {
    p.Command("compact").Permission(permission.User).
        AvailableWhen(func(c *sdk.AvailabilityContext) (bool, error) {
            return c.IsPrivate() || c.Has(permission.ChatAdmin), nil
        }).
        Handle(func(c *sdk.CommandContext) error {
            return c.Reply("Compacted.")
        })
}
```

Core 在 `/help` 或命令查询列出命令时执行判断，返回 `false` 就对该用户隐藏命令。用户直接输入命令或别名时，Core 在派发前复查，返回 `false` 就拒绝执行且不回复。

`AvailabilityContext` 只提供调用者和会话身份，没有事件。需要读取事件时用 `Rule`：它只在派发时过滤事件，返回 `false` 会静默跳过当前 Handler，让其他处理器继续处理，命令列表保持不变。

平台原生命令菜单无法按会话区分，因此会省略带 `AvailableWhen` 的命令。WebUI 的命令策略页会为这些命令显示「动态可用」标记。

## 规则

规则是一个返回「处理 / 不处理」的函数，在 Handler 之前执行：

```go
p.OnMessage().Filter(event.MessageFilter{ToMe: true}).
    Handle(func(c *sdk.MessageContext) error {
        return c.Reply("You called?")
    })
```

| 内置规则 | 含义 |
| --- | --- |
| `rule.ToMe()` | 消息是发给机器人的：私聊、@机器人，或者回复机器人的消息 |
| `rule.NotCommand()` | 这条消息没有被当成命令处理过 |
| `rule.Any(a, b)` | a、b 满足其一 |

写了多条规则时，全部满足才处理：

```go
p.OnMessage().Rule(rule.ToMe(), rule.NotCommand()).Handle(chat)
```

### 自己写规则

规则的类型是 `func(*sdk.RuleContext) (bool, error)`：

```go
func onlyGroups(c *sdk.RuleContext) (bool, error) {
    return c.IsGroup(), nil
}

func registerRollCall(p *sdk.Plugin, rollcall func(*sdk.CommandContext) error) {
    p.Command("rollcall").Rule(onlyGroups).Handle(rollcall)
}
```

规则返回 `false` 时这个 Handler 被跳过，其他插件照常处理这条消息。

## 处理顺序

Core 依次处理路径命令、文本匹配、Agent 消息事件、Raw 和其他消息事件。命中路径命令时跳过文本匹配和 Raw。同一阶段按 `Priority` 从小到大执行，缺省为 0：

```go
	p.OnMessage().Priority(-10).Handle(first)
```

先执行的 Handler 可以让后面的不再执行：

```go
func first(c *sdk.MessageContext) error {
	c.StopPropagation()
	return nil
}
```
