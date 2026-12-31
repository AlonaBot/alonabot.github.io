---
title: AI conversations (Agent)
description: Configure model-powered conversations, tool policies, context compression, and shared LLM access.
---

Agent is the official AI conversation component and requires component protocol 3 on both Core and Agent. Docker Compose includes it; for archives or the installation script, follow [Install official components](install.md#install-official-components). It provides two capabilities:

- Model-powered conversations that can invoke plugin tools, MCP tools, and platform actions.
- Shared model and turn services for other plugins; see [Model access](../advanced/llm.md) and [Agent SDK](../advanced/agent-sdk.md).

## Configure models

Open Agent configuration in WebUI (or use the dedicated Models page after enabling Agent):

1. Add a service under **Providers** with its protocol, endpoint, and API key.
2. Add one or more models under **Models** bound to that provider.
3. Select a model as **Chat model**.

Supported protocols: `openai`, `openai-compatible`, `openai-responses`, `anthropic-messages`, `gemini-generate-content`, and `ollama-chat`.

Declare accepted media inputs in `models[].input_modalities`:

- `[]` (empty): sync capabilities automatically from the provider or `models.dev`.
- `["text"]`: explicitly text-only (`text` is ignored when combined with other modalities).
- `["image"]` (or any combination of `image`, `file`, `video`, `audio`): declare multimodal inputs (text is implicit).

```json
{
  "models": [
    {
      "name": "vision-chat",
      "provider": "example-provider",
      "model": "example-vision",
      "type": "chat",
      "input_modalities": ["image"],
      "context_window": 128000,
      "max_output_tokens": 4096
    }
  ]
}
```

When a model does not accept images directly (or the message role is not `user`), Agent falls back to `image_caption_model`. For plugin attachment constraints and error codes, see [Model access](../advanced/llm.md).

### Example: Connect an OpenAI-compatible service

Assuming your provider gives endpoint `https://llm.example.com/v1` and model ID `example-chat` (replace with your real credentials), the equivalent Agent configuration JSON is:

```json title="plugins/alonabot-agent-official/config.json"
{
  "providers": [
    {
      "openai": {
        "name": "example-provider",
        "protocol": "openai-compatible",
        "base_url": "https://llm.example.com/v1",
        "api_keys": [
          { "key": "sk-your-api-key" }
        ]
      }
    }
  ],
  "models": [
    {
      "name": "example-chat-local",
      "provider": "example-provider",
      "model": "example-chat",
      "type": "chat",
      "input_modalities": ["image"],
      "context_window": 128000,
      "max_output_tokens": 4096
    }
  ],
  "chat_model": "example-chat-local"
}
```

Once applied and enabled, verify by sending `/ask Explain a to-do list in one sentence` in chat.

## Skill selection

The Agent Skills page shows the source, supported adapters and global switch. Use **Profiles → AI → Skills** to adjust a profile. Bundled files are read-only and follow the active component version. Disabling the component hides its skills. Sleeping components retain their skills.

The model sees a table of applicable names and summaries. A user skill keeps its original name when names collide. Other entries receive short aliases such as `recap-2`. Follow a sufficient summary directly. For details use `load_skill({"name":"recap-2"})` with the name shown in this turn. Scripts run under the existing approval policy in a temporary copy of the bundled skill. Review the source, version, path and arguments before approving.

## Conversation triggers

| Trigger | Behavior |
| --- | --- |
| `/ask <prompt>` | Available when the conversation service is enabled |
| Free conversation | Responds without a command according to **Free conversation triggers** (`private`, `mention`, `wake_word`) |
| Wake words | Responds when a message contains a word from **Wake words** |

In groups, prefer `mention` or `wake_word` so the bot does not reply to every message.

### Control access to Agent

- To turn off user chat only, disable **Conversation service** (`conversation_service_enabled`) in the selected AI preset. Plugins retain access to model services and proactive turns.
- To disable Agent services for the whole Profile, an administrator can send `/agent off`. Core also blocks plugins from calling Agent on behalf of those conversations. Use `/agent on` to restore access.
- `/persona` and `/provider` edit the selected Agent preset. Check which Profiles share it first. Editing the default preset changes base settings. `/busy` and `/usage` are open to everyone by default. Adjust command access under **Permissions** in WebUI.

:::warning Upgrading Agent with plugin allowlists

Agent automatically removes each legacy list (`llm_service_allowed_plugins` or `hook_allowed_plugins`) that contains `"*"`. If either list is present without `"*"`, even when empty, migration stops. Review which installed plugins may call models, run hooks, or read conversations. Remove the restricted key and retry only if you accept opening that access to all plugins. The conversation service switch controls user chat only.

:::

## Chat commands

| Command | Who can run it | Action |
| --- | --- | --- |
| `/ask <prompt>` | Everyone | Ask a question |
| `/new` (alias `/reset`) | Bot admins in shared groups; users in personal sessions | Clear conversation entries and compression checkpoints |
| `/compact [focus]` | Bot admins in shared groups; users in personal sessions | Compact context manually, e.g. `/compact preserve file paths` |
| `/agent on`, `/agent off` | Bot admins | Enable or disable Agent for all conversations using the current Profile |
| `/persona [name]` | Bot admins | View or switch persona |
| `/provider [name]` | Bot admins | View or switch model |
| `/profile [name]` | Bot admins | View or switch the current conversation's Profile |
| `/think [level\|reset]` | Bot admins in shared groups; users in personal sessions | View, select, or reset the current model's thinking level |
| `/status` | Everyone | View the phase, model, and context usage of your task |
| `/stop` | The task owner; bot admins can stop the current task in shared groups | Stop the task; completed actions are not undone |
| `/queue [text]` | Everyone | View your queue size, or start a separate turn after the current task |
| `/steer <text>` | The task owner | Redirect the running task |
| `/interrupt <text>` | The task owner | Before the model starts replying, cancel and resubmit with the added text |
| `/busy [policy\|reset]` | Everyone | View or set your busy policy in this conversation |
| `/usage [today\|7d\|30d]` | Everyone | View your own model usage |

Before using `/compact`, ensure the active chat model has an effective `context_window` larger than `max_output_tokens`. `summary` mode accepts an optional focus; `truncate` mode takes no focus argument. Groups share one conversation by default (`member_sessions: false`), so even group owners and moderators need bot admin privileges to reset or compact a shared group conversation.

## All settings {#common-settings}

The Profile column marks fields you can override in an [Agent preset](profiles.md#presets). Manage personas, MCP servers and skills on the Agent pages in WebUI.

### Models and fallback

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `providers` | Empty | | Model services; see [Provider fields](#provider-fields) |
| `models` | Empty | | Models; see [Model fields](#model-fields) |
| `chat_model` | Empty | ✓ | Chat model |
| `fallback_chat_models` | Empty | | Models tried in order when the primary model fails |
| `cooldown_enabled` | `true` | | When a provider reports a rate limit with a recovery time, skip that key until then |
| `proxy_url` | Empty | | Default proxy for model services; supports HTTP, HTTPS, and SOCKS5. Empty uses the environment |
| `embedding_model` | Empty | | Embedding model used when a plugin requests vectors without naming one |
| `image_caption_model` | Empty | ✓ | Model that describes images when the chat model cannot read them. Empty keeps an image placeholder |
| `image_caption_prompt` | Describe visible content only | ✓ | Prompt used to describe images |

### Triggers and replies

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `triggers` | `["private", "mention"]` | ✓ | Free conversation triggers: `private` chats, `mention` or reply in groups, `wake_word`. Clear it to respond only to `/ask` |
| `wake_words` | Empty | ✓ | Wake words |
| `respond_to_bare_mention` | `true` | ✓ | Reply when a group message only mentions the bot |
| `follow_up_seconds` | `15` | ✓ | In groups, how many seconds after a task starts its initiator can add to it without mentioning the bot; `0` disables it. No effect on platforms that report only mentions |

### Consecutive messages and busy handling

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `merge_messages` | `false` | ✓ | Merge consecutive messages from one person into one request |
| `merge_quiet_seconds` | `2` | ✓ | Start after this many quiet seconds; each new message restarts the timer |
| `merge_max_seconds` | `10` | ✓ | Longest wait from the first message |
| `busy_policy` | `auto` | ✓ | What to do with messages that arrive during a task; see below |

| `busy_policy` | Behavior |
| --- | --- |
| `auto` | Choose by the current phase |
| `queue` | Start a separate turn after the current task |
| `steer` | Redirect the current task before its next output or tool call |
| `interrupt` | Cancel and resubmit if the model has not replied yet; otherwise queue |

### Conversations and context

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `history_entries` | `20` | ✓ | Number of history entries included, `0`–`500` |
| `member_sessions` | `false` | ✓ | Give each group member a separate conversation. When off, the group shares one |
| `default_persona` | Empty | ✓ | Default persona |
| `show_group_name` | `false` | ✓ | Tell the model the group name |
| `datetime_prompt` | `true` | ✓ | Tell the model the current date and time |
| `timezone` | Empty | ✓ | Timezone for the date, time, and `/usage`, such as `Asia/Shanghai`. Empty uses the host timezone |

### Context compression

Long conversations are compressed automatically when the model has an effective `context_window`.

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `compression_mode` | `summary` | ✓ | `summary` condenses earlier content; `truncate` drops earlier turns |
| `compression_threshold` | `80` | ✓ | Input usage percentage that triggers compression, `51`–`99` |
| `compression_model` | Empty | ✓ | Model that writes summaries; empty uses the current chat model |
| `compression_prompt` | Empty | ✓ | Custom context compression prompt; replaces the built-in summary prompt when set, or uses the built-in prompt when empty |

### Memory

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `memory_enabled` | `false` | ✓ | Enable built-in cross-conversation memory |
| `memory_profile_scope` | `global` | | Scope of user memory. `global` shares it across chats; `per_chat` limits groups to what was recorded there, while the user's own private chat still sees everything |

### Tools, skills, and plugins

| Setting | Default | Profile | Meaning |
| --- | --- | --- | --- |
| `tool_search` | `true` | ✓ | Let the model look up plugin and MCP tools on demand. When off, every request includes all tool definitions |
| `skills` | `{}` | ✓ | Whether each skill is on; unlisted skills are on. Set it in **Profiles → AI → Skills** |
| `conversation_service_enabled` | `true` | ✓ | Enable user chat, including `/ask`, free conversation, group follow-ups and choice buttons |
| `turn_result_retention_seconds` | `3600` | | How long results of plugin-started turns are kept after they end |

### Provider fields

Fields of each entry in `providers`:

| Field | Default | Meaning |
| --- | --- | --- |
| `name` | Required | Name referenced by `models[].provider` |
| `protocol` | From the chosen template | API protocol; see [Configure models](#configure-models) |
| `base_url` | From the chosen template | API address |
| `api_keys` | Empty | Keys in the form `[{"key": "..."}]`. Leave empty for services without authentication |
| `key_order` | `ordered` | Order for several keys: `ordered` prefers earlier ones, `round_robin` takes turns |
| `max_attempts` | `3` | Maximum attempts per chat model, including the first |
| `cooldown` | `inherit` | Rate limit cooldown: `inherit` follows `cooldown_enabled`, or `enabled`, `disabled` |
| `timeout` | `0` | Seconds to wait for the provider to start responding; `0` means no limit. Streaming duration is not limited |
| `stream` | `true` | Receive replies as a stream |
| `proxy` | `inherit` | `inherit` uses the global `proxy_url`, `direct` bypasses proxies, `custom` uses this provider's `proxy_url` |
| `proxy_url` | Empty | Proxy for this provider; required when `proxy` is `custom` |
| `headers` | Empty | Extra request headers in the form `[{"name": "...", "value": "..."}]` |
| `extra_body` | Empty | JSON object added to the request body; it cannot override fields set by Agent |

### Model fields

Fields of each entry in `models`:

| Field | Default | Model type | Meaning |
| --- | --- | --- | --- |
| `name` | Required | All | Name referenced by settings such as `chat_model` |
| `provider` | Required | All | Provider name |
| `model` | Required | All | Model ID at the provider |
| `type` | `chat` | | `chat`, `embedding`, `rerank`, `speech_to_text`, `text_to_speech`, or `decision` |
| `context_window` | `0` | Chat | Context size in tokens; `0` detects it |
| `max_output_tokens` | `0` | Chat | Maximum output tokens; `0` detects it |
| `input_modalities` | `[]` | Chat | Accepted inputs; see [Configure models](#configure-models) |
| `reasoning_levels` | `[]` | Chat | Available thinking levels, such as `["low", "high"]`; empty detects them |
| `reasoning_default` | Empty | Chat | Default thinking level; must be in `reasoning_levels` |
| `image_max_edge` | `0` | Chat | Shrink images to this longest edge in pixels before sending; `0` keeps the size |
| `image_format` | `keep` | Chat | Format after shrinking: `keep`, `jpeg`, or `png` |
| `image_quality` | `85` | Chat | JPEG quality after shrinking, `1`–`100` |
| `dimensions` | `0` | Embedding | Vector dimensions; `0` uses the model default. After a change, plugins must rebuild stored vectors |
| `voice` | Empty | Speech synthesis | Voice name; empty uses `alloy` for OpenAI and `Kore` for Gemini |
| `tool_call`, `structured_output` | `auto` | All | Whether tool calling and structured output are supported, for display only: `auto`, `supported`, `unsupported` |
| `catalog_entry` | Empty | All | Matching [models.dev](https://models.dev) entry as `provider ID/model ID`, for when automatic matching is wrong |

Detected values come from the provider first, then models.dev.

## Tool calls and confirmation {#tool-calls-and-confirmation}

Alongside plugin and MCP tools, the model can discover and invoke actions declared by the current Adapter instance. During an in-flight chat event, Core isolates platform action discovery and execution to the originating Adapter instance and matching chat type (private, group, or channel), preventing cross-platform, cross-account, or incompatible chat-type calls. With `tool_search` enabled, Agent starts with names and short descriptions and loads full schemas on demand; subsequent turns reuse discovered tools and message formats for the same conversation, instance, and Profile until `/new` clears the working set.

:::caution Enable only the platform actions you need
Agent allows only platform actions marked read-only by default. Write, destructive and unclassified actions default to **Deny**. To enable an action such as muting, set its execution policy to **Allow** or **Confirm** under **Profiles → Tools**. Changing user permissions alone leaves the execution policy intact.

Actions also check the requesting user's permissions. For example, the official adapters let Agent mute or remove members only for an admin of the current group or a bot administrator. A group admin's permission counts only in the group where the message was sent. You can view each action's requirement under **Permissions → Tools** in WebUI, and restrict it further.
:::

Background tasks without a trusted user cannot execute Confirm actions. Pending confirmations can be resolved by the requesting user via chat buttons, or by an administrator in WebUI or via the [Admin API](../reference/admin-api.md#live-tasks-and-tool-confirmations). For declaring tools, visibility, and confirmation behavior in plugins, see [Building tools](../advanced/tools.md).

## Execution records, usage, and live tasks

- **Execution records**: Agent reports per-stage records (`queue`, `context`, `model`, `tool`, `confirmation`, `delivery`, `run`) to Core; configure capture toggles and tiered retention in [Settings](settings.md#execution-records-and-tiered-retention).
- **Usage and live tasks**: Inspect active turns, cancel running tasks, and review model usage in WebUI (**Logs and traces**, **Live tasks**) or programmatically via the [Admin API](../reference/admin-api.md#logs-traces-execution-records-and-model-usage).

## Memory and replacement

Agent includes built-in cross-conversation memory editable from the Agent page in WebUI. Disable or uninstall Agent independently of other components (only plugins calling the shared model service are affected), or swap in a community Agent with `--replace`.
