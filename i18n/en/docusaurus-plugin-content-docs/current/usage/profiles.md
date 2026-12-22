---
title: Profiles
description: Override plugin settings, conversation access, tool policies, and message archiving per bot account or conversation.
---

A **Profile** stores a set of configuration overrides that can be assigned to an Adapter instance or an individual conversation. Unassigned conversations use `default`.

## Create and assign

Manage Profiles in WebUI under **Profiles**, or use the CLI:

```sh
# Create a profile (pass --from <ID> to copy an existing one)
alonabot profile create work

# List profiles and find IDs
alonabot profile list

# Override a profile-enabled plugin field
alonabot profile set <ID> alonabot-plugin-todo limit 50

# Assign to an Adapter instance or a conversation SID
alonabot profile assign <ID> main
alonabot profile assign <ID> "main:group:-100123456"
```

Remove an assignment or restore a field to its base value:

```sh
alonabot profile unassign "main:group:-100123456"
alonabot profile unset <ID> alonabot-plugin-todo limit
```

## Resolution precedence

When an event arrives or Core sends a message, it resolves the effective Profile in descending priority. Changes take effect on the next invocation without restarting components:

1. Profile assigned to the specific conversation SID.
2. Profile assigned to the Adapter instance.
3. Global `default` Profile.
4. Core and component built-in defaults.

See [State ownership, storage, and config resolution](../internals/storage-and-state.md) for full resolution and storage details.

## Disable a plugin in a conversation

Disable any plugin inside a Profile from WebUI. In conversations using that Profile:

- The plugin's commands are unavailable, and its text matchers and event Handlers are skipped.
- Scheduled tasks and services called by other plugins continue running normally.

## Conversation access control

Open **Profiles → Platform & messaging** in WebUI (or call `GET`/`PUT /api/v2/profiles/{id}/session-access`) to configure conversation access:

| Mode | Behavior |
| --- | --- |
| `all` | Allow every conversation (default) |
| `allow` | Allow only listed conversation SIDs; an empty list denies all |
| `deny` | Deny listed conversation SIDs; an empty list allows all |

Rules apply to commands, Agent, events, and outbound sends. Lists match full SIDs exactly (up to 1,000 entries), with separate entries for private chats, groups, and topics:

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

- Direct message: `main:private:123456789`
- Group chat: `main:group:-100123456`
- Topic inside a group (with `#topicID`): `main:group:-100123456#42`

## Message archive {#message-archive}

Each Profile (including `default`) controls message archiving independently and starts disabled. Core stores inbound messages, confirmed outbound text, and edits in `history.sqlite`; recalled messages leave only a Recall Tombstone.

:::caution Archive read access
**All installed plugins can read an enabled archive.** Before enabling archiving, review which plugins you trust and which instances and conversations use the Profile.
:::

Read or replace the policy with `GET`/`PUT /api/v2/profiles/{id}/history` (omitting `days` or setting `0` keeps 30 days; omitting `per_session` or setting `0` keeps unlimited entries; the first limit reached applies). See [Admin API reference](../reference/admin-api.md#profile-message-archive) for examples, and [Message archive and platform pull](../advanced/history.md) for the plugin SDK.

## Tool and operation policies

Policies set on `default` act as global overrides; other Profiles can define their own overrides. Platform actions appear under **Profiles → Tools** in WebUI keyed by platform, action, and version. See [Tool calls and confirmation](agent.md#tool-calls-and-confirmation) before enabling Agent.

## For plugin developers

To declare `"profile": true` on schema fields and distinguish `c.Config()` from `p.Config()` in Go, see [Advanced configuration and Profile overrides](../advanced/config.md).
