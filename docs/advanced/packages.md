---
title: 组件包管理
description: 使用 sdk/packages 在管理员命令中列出已安装组件，并从 GitHub Release 安装或更新组件。
---

`sdk/packages` 允许插件在活跃 Handler 中代表机器人管理员查看、安装与更新组件。Core 根据触发原始消息的 Actor 校验管理员身份：非管理员返回 `errcode.PermissionDenied`，不在活跃 Handler 中调用返回 `errcode.FailedPrecondition`。

| 函数 | 返回值 | 说明 |
| --- | --- | --- |
| `packages.List(c)` | `([]packages.Info, error)` | 按 ID 排序返回所有已安装组件（含 `ID`、`Name`、`Version`、`Role`、`Source`、`Enabled`） |
| `packages.Install(c, source)` | `(packages.Info, []string, error)` | 从 `owner/repo` 的 GitHub Release 安装组件，返回组件信息与受影响组件 ID 列表 |
| `packages.Update(c, id)` | `(packages.Info, []string, error)` | 将已安装组件更新到最新的 GitHub Release，返回当前安装记录与受影响组件 ID 列表 |

## 列出与安装组件

`packages.Install` 视为管理员已授权信任该来源及同类组件替换；提供聊天命令前应先向管理员确认目标仓库。即使返回错误，`info` 和 `affected` 仍可能包含已完成的部分结果，应一并检查或记录：

```go title="packages.go"
package plugin

import (
	"fmt"
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/packages"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func registerPackageAdmin(p *sdk.Plugin) {
	p.Command("components").Permission(permission.Admin).Handle(func(c *sdk.CommandContext) error {
		installed, err := packages.List(c)
		if err != nil {
			return err
		}
		if len(installed) == 0 {
			return c.Reply("No installed components.")
		}
		lines := make([]string, 0, len(installed))
		for _, item := range installed {
			lines = append(lines, fmt.Sprintf("%s %s (%s, enabled=%v)", item.ID, item.Version, item.Role, item.Enabled))
		}
		return c.Reply(strings.Join(lines, "\n"))
	})

	p.Command("install-pkg").Permission(permission.Admin).Handle(func(c *sdk.CommandContext, source string) error {
		info, affected, err := packages.Install(c, source)
		if err != nil {
			if info.ID != "" || len(affected) > 0 {
				slog.Warn("install returned partial result", "id", info.ID, "affected", affected, "error", err)
			}
			if errcode.Of(err) == errcode.PermissionDenied {
				return c.Reply("Administrator permission is required.")
			}
			return err
		}
		return c.Reply(fmt.Sprintf("Installed %s %s (affected: %s)", info.ID, info.Version, strings.Join(affected, ", ")))
	})
}
```

## 更新组件

`packages.Update` 按 ID 更新组件。组件已是最新版本时不会重启，返回当前记录且没有错误，比较更新前后的 `Version` 即可判断是否有变化。

以下情况返回 `errcode.FailedPrecondition`：

- 最新发布的版本低于已安装版本。
- 组件正在处理本次调用，例如插件更新自己，或 Agent 的工具更新 Agent。
- 有其他安装或更新正在进行。
- 新版本会影响依赖它的组件，此时 `affected` 列出这些组件。

下载可能超过普通命令的处理时间，命令应使用[`.Continue()`](../tutorial/conversation.md)：

```go title="update.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/packages"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func registerPackageUpdate(p *sdk.Plugin) {
	p.Command("update-pkg").Permission(permission.Admin).Continue().Handle(func(c *sdk.ContinuationContext, id string) error {
		info, _, err := packages.Update(c, id)
		if err != nil {
			return err
		}
		return c.Reply(fmt.Sprintf("%s is now at %s.", info.ID, info.Version))
	})
}
```
