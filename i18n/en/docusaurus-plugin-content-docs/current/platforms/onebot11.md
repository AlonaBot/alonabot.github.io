---
title: OneBot 11
description: Connect QQ and other platforms through OneBot 11.
---

OneBot 11 is a general bot protocol. AlonaBot communicates with QQ through an implementation such as NapCat or Lagrange.

To send and receive messages over a forward or reverse WebSocket without Core, see [Running an adapter on its own](../tutorial/standalone-adapter.md).

## Connect

After configuring an account, Core installs and enables the official OneBot 11 Adapter at startup. First use requires internet access. [Reinstall manually](../usage/install.md#install-official-components) if you previously uninstalled it.

1. Install and sign in to a OneBot 11 implementation. Enable **forward WebSocket** and note the address, such as `ws://127.0.0.1:3001`, and access token.

2. Add this to `core_config.json`:

```json title="core_config.json"
{
  "adapters": {
    "onebot11": {
      "instances": {
        "qq": {
          "ws_url": "ws://127.0.0.1:3001",
          "access_token": "${ONEBOT_TOKEN}"
        }
      }
    }
  }
}
```

3. Restart Core.

### Reverse connection

Use reverse mode when Core cannot reach the OneBot implementation and the implementation must connect instead:

```json title="core_config.json"
{
  "adapters": {
    "onebot11": {
      "instances": {
        "qq": {
          "mode": "reverse",
          "self_id": "123456789",
          "access_token": "${ONEBOT_TOKEN}"
        }
      }
    }
  }
}
```

Add a **reverse WebSocket** in the OneBot implementation with the same access token and this address, where `qq` is the account's instance name:

```text
ws://127.0.0.1:7650/plugins/alonabot-adapter-onebot11/ws/qq
```

If Core is served from an HTTPS domain, replace `ws://127.0.0.1:7650` with `wss://` and the domain.

## Account settings

| Key | Default | Meaning |
| --- | --- | --- |
| `mode` | `forward` | `forward`: AlonaBot connects to the OneBot implementation. `reverse`: the implementation connects to AlonaBot |
| `ws_url` | Required in forward mode | Forward WebSocket address of the implementation, starting with `ws://` or `wss://` |
| `self_id` | Required in reverse mode | The bot's QQ number; must match the signed-in account |
| `access_token` | Empty | Access token. In forward mode, set it only if the implementation requires one. Required in reverse mode |
| `media_url_base` | Empty | Address the implementation uses to reach Core; empty uses `base_url` |
| `media_dir.local` | Empty | Shared directory path as seen by AlonaBot |
| `media_dir.remote` | Same as `media_dir.local` | The same directory as seen by the implementation |

### Images or files fail to send

By default the OneBot implementation downloads local images and files from Core. If it runs on another machine or in a container and cannot reach `base_url`, choose one:

- It can reach Core at another address: set `media_url_base` to that address, such as `http://192.168.1.10:7650`.
- The two can share a directory: set `media_dir` to skip the download. Create the directory first. AlonaBot needs read and write access, and the implementation needs read access.

```json
{ "media_dir": { "local": "/data/shared", "remote": "/app/shared" } }
```

## Message format and reconnection

- Configure the implementation to report messages in **array format** rather than CQ-code strings.
- Forward connections reconnect automatically. In reverse mode the implementation reconnects.

## Query account operations

See [Query account capabilities](index.md#query-account-capabilities).
