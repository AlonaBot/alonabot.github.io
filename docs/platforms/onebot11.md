---
title: OneBot 11
description: 通过 OneBot 11 协议接入 QQ 等平台。
---

OneBot 11 是一个通用的机器人协议。AlonaBot 通过实现该协议的程序（比如 NapCat、Lagrange）与 QQ 通信。

使用正向或反向 WebSocket 单独收发消息时，见[独立运行 Adapter](../tutorial/standalone-adapter.md)。

## 接入

按下面的步骤配置账号后，Core 会在启动时自动安装并启用官方 OneBot 11 Adapter，首次接入需要联网。曾手动卸载过的 Adapter 需要[手动重装](../usage/install.md#安装官方组件)。

1. 安装并登录一个 OneBot 11 实现，在它的设置里开启**正向 WebSocket**，记下地址（如 `ws://127.0.0.1:3001`）和访问令牌。

2. 写进 `core_config.json`：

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

3. 重启 Core。

### 反向连接

OneBot 实现无法被 Core 访问、需要由它主动连接时，用反向模式：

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

在 OneBot 实现中添加**反向 WebSocket**，填写同样的访问令牌和下面的地址，其中 `qq` 是账号的实例名：

```text
ws://127.0.0.1:7650/plugins/alonabot-adapter-onebot11/ws/qq
```

Core 使用 HTTPS 域名时，把 `ws://127.0.0.1:7650` 换成 `wss://` 加域名。

## 账号设置

| 键 | 缺省值 | 含义 |
| --- | --- | --- |
| `mode` | `forward` | `forward` 由 AlonaBot 连接 OneBot 实现，`reverse` 由 OneBot 实现连接 AlonaBot |
| `ws_url` | 正向必填 | OneBot 实现的正向 WebSocket 地址，以 `ws://` 或 `wss://` 开头 |
| `self_id` | 反向必填 | 机器人的 QQ 号，须与实际登录的账号一致 |
| `access_token` | 空 | 访问令牌。正向模式下对方设置了才需要填，反向模式必填 |
| `media_url_base` | 空 | OneBot 实现访问 Core 时使用的地址，留空使用 `base_url` |
| `media_dir.local` | 空 | 共享目录在 AlonaBot 一侧的路径 |
| `media_dir.remote` | 同 `media_dir.local` | 同一目录在 OneBot 实现一侧的路径 |

### 图片和文件发不出去

发送本地图片和文件时，OneBot 实现默认从 Core 下载。它在另一台机器或容器中、无法访问 `base_url` 时，选一种方式：

- 能通过其他地址访问 Core：把 `media_url_base` 设为该地址，例如 `http://192.168.1.10:7650`。
- 能共享目录：设置 `media_dir`，不再经过网络下载。目录要提前建好，AlonaBot 需要读写权限，OneBot 实现需要读取权限。

```json
{ "media_dir": { "local": "/data/shared", "remote": "/app/shared" } }
```

## 消息格式与重连

- OneBot 实现要设置成**数组格式**上报消息，不要用字符串（CQ 码）格式。
- 正向连接断开后会自动重连，反向连接由 OneBot 实现重连。

## 查询账号操作

见[查询账号能力](index.md#查询账号能力)。
