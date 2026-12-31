---
title: Profiles
description: Override plugin settings, conversation access, and tool policies per bot account or conversation.
---

A **Profile** controls conversation access, reply settings, tool policies and component switches. It selects a **preset** for each component. For example, two groups can share the same Agent model and persona while keeping separate tool policies.

## Create and assign

New accounts inherit the system default. Select **Session profiles** on an account card to manage conversations within account settings. Profile assignments save automatically. Select **Save account settings** after editing connection parameters. To manage multiple accounts, use the scope dialog under **Profiles** and select an account. Search for a conversation by title or SID. Pick a profile or restore account inheritance. Enter a full SID manually for a conversation missing from the list.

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

## Share or separate presets {#presets}

1. Open the component settings under **Plugins** in WebUI. Under **Preset**, create a preset or copy an existing one. Name it, edit the overridable fields and save. Edit global fields in the default preset.
2. Under **Profiles**, select the target Profile and choose the saved preset for this component. Select the same preset in other Profiles to share its settings.
3. Check which Profiles use the preset before editing it. To change just one Profile, copy the preset and switch that Profile to the copy first. Deleting a named preset switches every linked Profile to the default preset.

For a non-`default` Profile, `profile set` edits the linked preset. Core creates and binds one if needed. `profile unset` removes a field override so that it inherits its base value.

## Resolution precedence

When an event arrives or Core sends a message, it resolves the effective Profile in descending priority. Changes take effect on the next invocation without restarting components:

1. Profile assigned to the specific conversation SID.
2. Profile assigned to the Adapter instance.
3. Global `default` Profile.

After selecting one Profile, Core looks up each component’s preset. The default preset uses the base configuration. A named preset overrides only fields marked `"profile": true` in the schema. All other values come from the base configuration.

See [State ownership, storage, and config resolution](../internals/storage-and-state.md) for full resolution and storage details.

## Disable a plugin in a conversation

Disable any plugin inside a Profile from WebUI. In conversations using that Profile:

- The plugin's commands are unavailable, and its text matchers and event Handlers are skipped.
- Scheduled tasks and services called by other plugins continue running normally.

## Conversation access control

Open **Profiles → Platform & messaging** in WebUI (or call `GET`/`PUT /api/v1/profiles/{id}/session-access`) to configure conversation access:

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

## Tool and operation policies

Policies set on `default` act as global overrides; other Profiles can define their own overrides. Platform actions appear under **Profiles → Tools** in WebUI keyed by platform, action, and version; for non-`default` Profiles bound to specific platform accounts or conversations, the panel automatically hides actions from unrelated platforms (and offers a one-click cleanup banner if stale overrides remain). At runtime, Core always isolates platform actions to the active conversation's Adapter instance and chat type. See [Tool calls and confirmation](agent.md#tool-calls-and-confirmation) before enabling Agent.

## For plugin developers

To declare `"profile": true` on schema fields and distinguish `c.Config()` from `p.Config()` in Go, see [Advanced configuration and Profile overrides](../advanced/config.md).
