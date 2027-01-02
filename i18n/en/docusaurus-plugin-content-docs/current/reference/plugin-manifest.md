---
title: plugin.yaml reference
description: Every field in the plugin.yaml component manifest, with defaults and applicable components.
---

`plugin.yaml` sits at the project root and declares a component's identity, pages, and runtime requirements. Plugins, Adapters, Agents, and WebUIs share the same format.

```yaml title="plugin.yaml"
id: alonabot-plugin-todo
name: To-do List
version: 1.0.0
source: github.com/yourname/alonabot-plugin-todo
role: plugin
description: Keep a to-do list in chat
author: Your Name
icon: assets/icons/todo.svg
```

`alonabot check` rejects unknown fields and fields that do not apply to the component's role, and names the field.

## Basic information

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | Yes | Unique component identifier; see [Component ID](#component-id) |
| `name` | Yes | Display name |
| `version` | Yes | [SemVer](https://semver.org/) version without a leading `v` |
| `source` | Yes | Source repository, such as `github.com/owner/repo` |
| `role` | No | Component role: `plugin` (default), `adapter`, `agent`, or `webui` |
| `description` | No | One-line description |
| `author` | No | Author |
| `icon` | No | Component icon: an `.svg`, `.png`, or `.webp` file in the project; see [Component icon](../advanced/publish.md#component-icon) |

WebUI shows the name and description as written here. The command list in chat can follow the user's language; put translations under `metadata` in `i18n/<locale>.json`:

```json title="i18n/zh-CN.json"
{ "metadata": { "name": "待办清单", "description": "在聊天里记待办" } }
```

### Component ID

Published components use a fixed prefix per role: `alonabot-plugin-`, `alonabot-adapter-`, `alonabot-agent-`, or `alonabot-webui-`. The prefix must match `role`. The rest starts with a lowercase letter and may contain lowercase letters, digits, and `-`.

The ID also owns the component's configuration and data, so keep it unchanged after publishing.

## Bundled skills {#skills}

Plugins, adapters and Agents automatically package `skills/<folder>/SKILL.md` and accompanying files. To replace the default directory, set a relative path in `plugin.yaml`. The directory must exist inside the project. Keep secrets, symbolic links and unrelated files out of the tree.

```yaml
skills: resources/skills
```

`resources/skills/recap/SKILL.md`

```markdown
---
name: recap
description: Summarize decisions and owners from the conversation.
adapters: [onebot11, my-custom-adapter]
---
List each decision with its owner. Mark missing owners as unknown.
```

Omit `adapters` to allow all platforms. Otherwise supply a non-empty list of adapter IDs, including third-party IDs. The current adapter must match one entry. These rules also apply to user-installed skills.

## Pages

`pages` declares pages shown in WebUI. It applies to plugins, Adapters, and Agents:

```yaml title="plugin.yaml"
pages:
  dir: web
  items:
    - {id: home, title: To-do, icon: assets/todo.svg}
    - {id: history, title: History, entry: history.html}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `pages.dir` | Yes | Page directory, relative to the project root |
| `pages.items` | Yes | Pages in display order; at least one |
| `pages.items[].id` | Yes | Page identifier, unique within the component |
| `pages.items[].title` | Yes | English title |
| `pages.items[].entry` | No | Page file relative to `dir`; defaults to `index.html` |
| `pages.items[].icon` | No | Icon file relative to `dir` |

For the full path from declaring a page to calling endpoints, see [Pages and HTTP endpoints](../advanced/http.md#plugin-pages-and-page-kit).

## Platforms

`platforms` limits where the component can run. Omit it for no limit:

```yaml title="plugin.yaml"
platforms: [windows, linux/x64, macos/aarch64]
```

A system name alone covers all of its architectures; `system/architecture` matches only that combination.

| Part | Values |
| --- | --- |
| System | `linux`, `windows`, `darwin` (or `macos`) |
| Architecture | `amd64` (or `x64`, `x86_64`), `arm64` (or `aarch64`) |

Windows supports only `amd64`. Packaging, installation, startup, updates, and rollbacks all check this list and refuse a mismatch.

## Dependencies and recommendations

### Depend on other plugins

`plugin_dependencies` applies to plugins and Agents:

```yaml title="plugin.yaml"
plugin_dependencies:
  - plugin_id: alonabot-plugin-notes
    min_version: 1.2.0
    required: true
```

| Field | Required | Meaning |
| --- | --- | --- |
| `plugin_id` | Yes | ID of the plugin; list each plugin once |
| `min_version` | No | Minimum version; any version when omitted |
| `required` | No | Defaults to `false`. When `true`, a missing, disabled, or outdated dependency prevents the component from being enabled. When `false`, it only logs a warning |

### Recommend Adapters

`adapters` tells users which platforms suit the plugin. It affects neither enabling nor which messages the plugin receives:

```yaml title="plugin.yaml"
adapters:
  - telegram
  - qq:
      source: github.com/example/qq
      version: "^1.2.0"
```

A platform identifier alone recommends any Adapter for that platform. To name one implementation, provide both `source` and `version`, where `version` is a SemVer range.

## Runtime behavior

| Field | Applies to | Default | Meaning |
| --- | --- | --- | --- |
| `sleep_capable` | Plugins, Agents | `true` | Allow hibernation when idle. Set `false` to stay resident; see [Hibernation](../develop/rules.md#hibernation) |
| `prepare_effects` | Plugins, Agents | Detected | Accepts only `external`, for data such as external databases that framework rollback does not protect; see [Data](../develop/rules.md#data) |

## Role-specific fields

| Field | Applies to | Meaning |
| --- | --- | --- |
| `adapter_id` | Adapters, required | Platform identifier, such as `telegram`. It names the group under `adapters` in `core_config.json` and prefixes user IDs |
| `assets` | WebUIs, required | Static file directory, relative to the project root |
| `admin_api_min_major`, `admin_api_max_major` | WebUIs, required | Compatible Admin API version range; see [Admin API](admin-api.md) |

## Generated fields

The `plugin.yaml` inside a package has extra fields written by `alonabot pack`. **Do not declare them in your project**: `manifest_version`, `protocol_min_major`, `protocol_max_major`, `required_capabilities`, `os`, `arch`, `entrypoint`, and `migration_mode`.

## Paths

Paths in `icon`, `assets`, and `pages` use `/` separators. They cannot be absolute or contain `.`, `..`, or backslashes.
