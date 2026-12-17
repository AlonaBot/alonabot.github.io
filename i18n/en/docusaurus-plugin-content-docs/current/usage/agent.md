---
title: AI conversations (Agent)
description: Chat with models and share model access across plugins.
---

Agent is the official AI conversation component. Platform action discovery requires both Agent and Core to support component protocol 3. Docker Compose includes it; for archives or the installation script, follow [Install official components](install.md#install-official-components). It provides:

- Conversations with models, including calls to plugin tools.
- Shared [model access for plugins](../advanced/llm.md), with centrally configured credentials.

## Configure models

Open the Agent configuration in WebUI:

1. Add a model service under **Providers**, including its endpoint and API key.
2. Add the models you want under **Models**.
3. Select one as **Chat model**.

Supported APIs: OpenAI-compatible, OpenAI Responses, Anthropic Messages, Gemini, and Ollama. Most model services provide an OpenAI-compatible endpoint.

The Agent configuration form on the plugin details page saves and applies changes automatically. To use the separate model management page, enable Agent first, then click **Save** in the dialog. Once Agent is enabled and the settings take effect, test with `/ask hello`.

List the media types the model accepts in `models[].input_modalities`: `image`, `file`, `video`, or `audio`. Text is implicit. Use `["image"]` for a vision model or `[]` for text only. On load, Agent automatically converts `image_input` values `true` and `false` to those respective lists. An existing `input_modalities` list takes precedence.

`llm.Generate` and `agent.Run` currently process only image attachments. Agent sends images directly only when the message role is `user` and the model declares `image` support. Otherwise, Agent uses `image_caption_model` to describe the image. If a required caption model is unavailable or an attachment is not an image, the call returns `errcode.FailedPrecondition`.

### Example: Connect an OpenAI-compatible service

Suppose your provider gives you the endpoint `https://llm.example.com/v1` and the model ID `example-chat`. Substitute the values from your provider.

1. Under **Providers**, add an OpenAI template. Use `example-provider` as **Name**, select `openai-compatible` as **Protocol**, enter the endpoint as **Base URL**, and enter the provider-issued **API key**.
2. Under **Models**, add a model. Set **Name** to `example-chat-local`, **Provider** to `example-provider`, **Model ID** to `example-chat`, and **Model type** to `chat`.
3. Set **Chat model** to `example-chat-local`. Once the settings take effect and Agent is enabled, send `/ask Explain a to-do list in one sentence` in chat.

## Conversation triggers

| Trigger | Behavior |
| --- | --- |
| `/ask <prompt>` | Available at any time |
| Free conversation | Responds without a command. **Free conversation triggers** controls responses to private messages, mentions, and replies to the bot |
| Wake words | Responds when the message contains a word from **Wake words** |

For groups, enable mentions or wake words to avoid responding to every message.

## Chat commands

| Command | Users | Action |
| --- | --- | --- |
| `/ask <prompt>` | Everyone | Ask a question |
| `/new` (alias `/reset`) | Bot admins for shared groups; users for their own conversations | Clear conversation entries and compression checkpoints |
| `/compact [focus]` | Bot admins for shared groups; users for their own conversations | Compact context manually, e.g. `/compact preserve file paths` |
| `/agent on`, `/agent off` | Administrators | Toggle free conversation |
| `/persona [name]` | Administrators | View or switch persona |
| `/provider [name]` | Administrators | View or switch model |
| `/profile [name]` | Administrators | View or switch the current session's profile |

Before using `/compact`, set the current chat model's `context_window` above its maximum output token count. The default value of `0` triggers a configuration error. In `summary` mode, you can specify what to preserve. In `truncate` mode, send `/compact` without a focus argument.

Groups share a conversation by default (`member_sessions: false`). Group owners and moderators also need bot administrator privileges to reset or compact a shared conversation. In private chats and per-member group sessions, users can manage their own conversations.

## Common settings

| Setting | Purpose |
| --- | --- |
| Chat model | Model used for conversations |
| Fallback chat models | Models tried in order when the primary model fails |
| Personas, Default persona | Role instructions for the model |
| History entries | Number of historical messages included |
| Separate group conversations by member | Separate conversation per member or shared group conversation |
| Image caption model | Model used to understand user images |
| MCP servers | External MCP tool services |
| Skills directory | Directory containing skill files |
| Plugins allowed to generate text | Plugins allowed to call models; all are allowed by default |

Use [profiles](../advanced/profiles.md) to assign different models, personas, and triggers to different groups.

## Tool calls and confirmation

In addition to plugin and MCP tools, the model can use actions declared by the current adapter instance, such as looking up group information. With tool search enabled, Agent sees names and short descriptions first and loads full parameters on demand. Later turns reuse tools and inspected formats from retained history for the same chat, account, and profile. Switching targets starts a new discovery; `/new` clears the working set.

**Platform actions default to Allow**, including muting users, leaving groups, querying accounts, and actions with unspecified effects. The bot's platform privileges are not the same as the requesting user's. Before enabling Agent, use **Profiles → Tools** in WebUI to set **Deny** for actions that must not run and **Confirm** for actions that need review. Settings distinguish platforms, actions, and versions. A background task cannot execute a Confirm action when no trusted user can approve it. Core still checks the instance, chat access, and parent call; platform permissions still apply.

For cards or platform-native emoji, the model inspects the format and version with `GetMessageFormat`, then passes `type`, `version`, and `payload` to `SendMessage`. No per-format sending tool is needed.

## Memory

Agent can remember information across conversations, such as user preferences. View and edit memories on the Agent page.

## Replace or disable Agent

Disable or uninstall Agent independently of other features. Plugin model calls then fail. You can also install a community Agent component.
