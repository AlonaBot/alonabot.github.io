---
title: Package Management
description: List installed components, and install or update them from GitHub releases in admin handlers with sdk/packages.
---

`sdk/packages` lets plugins inspect, install, and update components on behalf of a Core administrator from an active handler. Core verifies the originating actor: non-admins receive `errcode.PermissionDenied`, and calls outside an active handler return `errcode.FailedPrecondition`.

| Function | Returns | Purpose |
| --- | --- | --- |
| `packages.List(c)` | `([]packages.Info, error)` | List installed components sorted by ID (`ID`, `Name`, `Version`, `Role`, `Source`, `Enabled`) |
| `packages.Install(c, source)` | `(packages.Info, []string, error)` | Install a component from a GitHub release (`owner/repo`), returning component metadata and affected component IDs |
| `packages.Update(c, id)` | `(packages.Info, []string, error)` | Update an installed component to its latest GitHub release, returning its current record and affected component IDs |

## List and install components

Calling `packages.Install` authorizes initial trust of that source and same-role replacement; show the repository and expected impact to the admin before invoking it. Retain the returned `info` and `affected` IDs even when `err != nil`:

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

## Update a component

`packages.Update` updates a component by ID. If the component is already up to date, Core does not restart it, and the call returns the current record without an error. Compare `Version` before and after the call to detect a change.

The call returns `errcode.FailedPrecondition` when:

- The latest release is older than the installed version.
- The component is handling the current call, such as a plugin updating itself or an Agent tool updating Agent.
- Another install or update is in progress.
- The new version would break components that depend on it. `affected` lists those components.

A download can outlast a normal command handler, so use [`.Continue()`](../tutorial/conversation.md):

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
