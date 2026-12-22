---
slug: /
title: Overview
description: Deploy bots, develop Go plugins, integrate platforms and AI, and understand AlonaBot Core internals.
---

AlonaBot is a lightweight, cross-platform Go chatbot framework. Independent components connect chat platforms, implement plugins, and provide AI capabilities.

This site covers AlonaBot `v0.6.0` and is organized into four top-level sections plus the Plugin Store.

## Start by role

| Section | What you want to do | Start here |
| --- | --- | --- |
| **Usage** | Install Core, connect Telegram / QQ, configure AI Agent, per-session profiles, and settings | [Installation](usage/install.md) → [Connect Telegram](platforms/telegram.md) |
| **Develop** | Build Go plugins, define AI tools and hooks, and implement custom platform Adapters | [Quick start](quick-start.md) → [Commands and arguments](tutorial/commands.md) |
| **Internals** | Understand multi-process architecture, routing & backpressure, hibernation/generations, storage, and safety | [Architecture](internals/architecture.md) → [Feature index](internals/status.md) |
| **Reference** | Look up CLI commands, Admin HTTP API, configuration schema, event types, and glossary | [CLI Reference](reference/cli.md) · [Admin API](reference/admin-api.md) |

## Core capabilities

- **Separate processes**: Core manages component startup, shutdown, health checks, and generation updates.
- **Modular components**: install and replace plugins, Adapters, Agents, and WebUI independently.
- **Low resource usage**: disabling a component releases its process. Plugins that support hibernation exit when idle and wake on demand.
- **Layered Go SDK**: commands, messaging, config & storage, plugin RPC, AI tools, Agent SDK, and real-Core testing.
- **Central management**: manage accounts, models, profiles, permissions, and logs via WebUI, CLI, and Admin API.
