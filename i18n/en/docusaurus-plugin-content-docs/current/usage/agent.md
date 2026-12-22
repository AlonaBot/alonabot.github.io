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
- `["text"]`: explicitly text-only (`text` cannot be combined with other modalities).
- `["image"]` (or any combination of `image`, `file`, `video`, `audio`): declare multimodal inputs (text is implicit). Legacy `image_input: true` is automatically migrated to `["image"]` on load.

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

## Conversation triggers

| Trigger | Behavior |
| --- | --- |
| `/ask <prompt>` | Available at any time |
| Free conversation | Responds without a command according to **Free conversation triggers** (`private`, `mention`, `wake_word`) |
| Wake words | Responds when a message contains a word from **Wake words** |

In groups, prefer `mention` or `wake_word` so the bot does not reply to every message.

## Chat commands

| Command | Who can run it | Action |
| --- | --- | --- |
| `/ask <prompt>` | Everyone | Ask a question |
| `/new` (alias `/reset`) | Bot admins in shared groups; users in personal sessions | Clear conversation entries and compression checkpoints |
| `/compact [focus]` | Bot admins in shared groups; users in personal sessions | Compact context manually, e.g. `/compact preserve file paths` |
| `/agent on`, `/agent off` | Bot admins | Toggle free conversation |
| `/persona [name]` | Bot admins | View or switch persona |
| `/provider [name]` | Bot admins | View or switch model |
| `/profile [name]` | Bot admins | View or switch the current conversation's Profile |

Before using `/compact`, ensure the active chat model has an effective `context_window` larger than `max_output_tokens`. `summary` mode accepts an optional focus; `truncate` mode takes no focus argument. Groups share one conversation by default (`member_sessions: false`), so even group owners and moderators need bot admin privileges to reset or compact a shared group conversation.

## Common settings

| Setting | Purpose |
| --- | --- |
| `chat_model` | Default chat model |
| `fallback_chat_models` | Models tried in order when the primary model fails |
| `default_persona` | Default persona (managed on the Agent page) |
| `history_entries` | Number of recent entries included |
| `member_sessions` | Isolate conversations per member or share one per group |
| `image_caption_model` | Vision model used to describe images for non-vision chat models |
| `skills_dir` | External directory for skill files |
| `llm_service_allowed_plugins` | Plugins allowed to call the shared model service; defaults to `["*"]` |

Override models, personas, and triggers per group using [Profiles](profiles.md).

## Tool calls and confirmation {#tool-calls-and-confirmation}

Alongside plugin and MCP tools, the model can discover and invoke actions declared by the current Adapter instance. With `tool_search` enabled, Agent starts with names and short descriptions and loads full schemas on demand; subsequent turns reuse discovered tools and message formats for the same conversation, instance, and Profile until `/new` clears the working set.

:::caution Review platform action policies before enabling
**Platform actions default to Allow**, including muting users, leaving groups, and account queries. The bot's platform privileges are not the requesting user's privileges. Before enabling Agent, open **Profiles → Tools** in WebUI to set forbidden actions to **Deny** and sensitive actions to **Confirm**, keyed by platform, action, and version.
:::

Background tasks without a trusted user cannot execute Confirm actions. Pending confirmations can be resolved by the requesting user via chat buttons, or by an administrator in WebUI or via the [Admin API](../reference/admin-api.md#live-tasks-and-tool-confirmations). For declaring tools, visibility, and confirmation behavior in plugins, see [Building tools](../advanced/tools.md).

## Execution records, usage, and live tasks

- **Execution records**: Agent reports per-stage records (`queue`, `context`, `model`, `tool`, `confirmation`, `delivery`, `run`) to Core; configure capture toggles and tiered retention in [Settings](settings.md#execution-records-and-tiered-retention).
- **Usage and live tasks**: Inspect active turns, cancel running tasks, and review model usage in WebUI (**Logs and traces**, **Live tasks**) or programmatically via the [Admin API](../reference/admin-api.md#logs-traces-execution-records-and-model-usage).

## Memory and replacement

Agent includes built-in cross-conversation memory editable from the Agent page in WebUI. Disable or uninstall Agent independently of other components (only plugins calling the shared model service are affected), or swap in a community Agent with `--replace`.
