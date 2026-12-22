---
title: Feature index
description: Quick navigation across plugin development, AI extensions, Adapters, operations, and Core internals.
---

## Plugin basics and advanced development

| Capability | Documentation |
| --- | --- |
| Commands, argument binding, and dynamic menus | [Commands](../tutorial/commands.md) |
| Replies, quotes, edits, recalls, and group actions | [Messages](../tutorial/messages.md), [Messaging & group actions](../advanced/messaging.md) |
| Media upload/download, streaming replies, and buttons | [Media & streaming](../advanced/media.md), [Buttons](../advanced/buttons.md) |
| HTML / Markdown / template rendering to images | [HTML rendering](../advanced/render.md) |
| Config binding, hot reload, dynamic fields, and profile overrides | [Config basics](../tutorial/config.md), [Advanced config & dynamic fields](../advanced/config.md) |
| SQLite / KV and GORM persistence | [Storage basics](../tutorial/storage.md), [Using GORM](../advanced/gorm.md) |
| Multi-turn conversations, schedules, matchers, and i18n | [Conversation](../tutorial/conversation.md), [Schedule](../advanced/schedule.md), [Matchers](../advanced/matching.md), [i18n](../advanced/i18n.md) |
| Web pages, HTTP proxies, subplugins, and publishing | [HTTP](../advanced/http.md), [Subplugins](../advanced/subplugins.md), [Publish](../advanced/publish.md) |
| Unit tests, real-Core tests, and `sdk/debug` | [Testing basics](../tutorial/testing.md), [Advanced testing & debugging](../advanced/testing.md) |
| Embedded Core and standalone Adapters | [Embedded mode](../tutorial/embedded.md), [Standalone Adapter](../tutorial/standalone-adapter.md) |

## Plugin collaboration and lifecycle

| Capability | Documentation |
| --- | --- |
| Inter-plugin RPC, streaming RPC, and PubSub broadcast | [Inter-plugin communication](../advanced/services.md) |
| Conversation history queries and custom archiving | [Message history & archiving](../advanced/history.md) |
| Package index, install, and self-update | [Package management](../advanced/packages.md) |
| Lifecycle callbacks and message interception hooks | [Lifecycle & message hooks](../advanced/hooks.md) |

## AI and Agent development

| Capability | Documentation |
| --- | --- |
| Register executable tools and confirmation policies for Agents | [Defining AI tools](../advanced/tools.md) |
| Call LLMs and embeddings directly from plugins | [Calling LLMs](../advanced/llm.md) |
| Intercept LLM calls, tool execution, and Agent turns | [AI & tool hooks](../advanced/agent-hooks.md) |
| Build custom Agents, tool loops, and session context | [Agent SDK](../advanced/agent-sdk.md) |
| Long-lived Agent goals and plan tracking | [Agent goals](../advanced/agent-goals.md) |

## Adapters and platforms

| Capability | Documentation |
| --- | --- |
| Adapter framework, instance lifecycle, and event reporting | [Adapter framework & instances](../develop/adapter.md) |
| Messaging, edit/recall, streaming, and media | [Messaging, streaming & media](../develop/adapter-messaging.md) |
| Custom actions, group management, webhooks, and config pages | [Actions, group management & config pages](../develop/adapter-extensions.md), [HTTP, webhooks & health checks](../develop/adapter-http.md) |
| Adapter conventions and built-in platform SDKs | [Adapter guidelines](../develop/rules.md), [OneBot 11 SDK](../platforms/onebot11-sdk.md), [Telegram SDK](../platforms/telegram-sdk.md) |

## Operations and reference

- **Usage**: [Install](../usage/install.md) · [Settings](../usage/settings.md) · [Manage instances & components](../usage/manage.md) · [Per-session profiles](../usage/profiles.md) · [WebUI](../usage/webui.md) · [AI chat (Agent)](../usage/agent.md)
- **Reference**: [CLI Reference](../reference/cli.md) · [Admin HTTP API](../reference/admin-api.md) · [Config schema](../reference/config-schema.md) · [Events](../reference/events.md) · [Glossary](../reference/glossary.md)

## Core internals

- [Core architecture and component model](architecture.md)
- [Event routing, backpressure, and delivery](routing-and-delivery.md)
- [Lifecycle, hibernation, and generations](lifecycle.md)
- [State ownership, storage, and config resolution](storage-and-state.md)
- [Execution governance, tool confirmation, and observability](execution-and-safety.md)
- [Wire protocol and built-in services](wire-protocol.md)
