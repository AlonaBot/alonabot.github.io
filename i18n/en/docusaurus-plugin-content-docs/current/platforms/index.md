---
title: Platform connections
description: Choose an Adapter and connect your bot to a chat platform.
---

Adapters handle platform connections and message conversion. Plugins use the unified SDK for commands and events.

| Platform | Adapter | Configuration |
| --- | --- | --- |
| Telegram | alonabot-adapter-telegram | [Bot token and connection](telegram.md) |
| OneBot 11 | alonabot-adapter-onebot11 | [WebSocket and access token](onebot11.md) |
| Custom | Build an Adapter or install a community component | [Build an Adapter](../develop/adapter.md) |

To receive or send messages directly, see [Running an adapter on its own](../tutorial/standalone-adapter.md).

## Local development

Run `alonabot run` in a terminal with no platform accounts configured to open terminal chat, or pass `--console` to force it on. Enter `#number` to click a button; edits appear as new lines marked `(edited)`:

```sh
alonabot run . --console
```

```text
> /poll
Pick one:
[1] Coffee  [2] Tea
> #1
You picked Coffee. (edited)
```

## Query account capabilities

Use the CLI to list active accounts and their operation catalogs:

```sh
alonabot adapter instance list
alonabot adapter actions main
```

Catalogs include input schemas. See [Adapter development](../develop/adapter.md) for testing steps.

The official QQ Adapter is available at [AlonaBot/alonabot-adapter-qq](https://github.com/AlonaBot/alonabot-adapter-qq); follow its README for account setup.
