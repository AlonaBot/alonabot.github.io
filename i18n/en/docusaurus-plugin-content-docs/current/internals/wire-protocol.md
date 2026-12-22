---
title: Wire protocol and built-in services
description: Component Protocol 3.0 transports, framing, multiplexing, controlled reentrancy, and Core built-in services.
---

import WireProtocolFlow from "@site/src/components/WireProtocolFlow";
import WireFrame from "@site/static/img/diagrams/en/wire-frame.svg";

If you build components with the official Go SDK, protocol details are handled automatically. Use this reference when implementing components in another language or debugging handshakes, deadlines, and cancellations.

## Protocol walkthrough

<WireProtocolFlow />

## Transports and authentication

Core establishes an authenticated **Wire Session** with each component process over one of two transports:

| Transport | Details |
| --- | --- |
| **Local TCP (default)** | Core listens on an ephemeral loopback port; the component connects back |
| **Standard I/O (`stdio`)** | Component `stdin` and `stdout` carry wire frames exclusively |

Because `stdout` may carry wire frames, **components must never write arbitrary text to `stdout`** (such as `fmt.Println`). Write all logs to `stderr` (handled automatically by the SDK's `slog` setup).

Each launched process receives a one-time startup token and must present it in the first `HELLO` frame; Core sends config and database specs only after verification.

## Framing and limits

<div className="doc-diagram-scroll"><WireFrame className="doc-diagram" /></div>

Every frame consists of a **4-byte unsigned big-endian length prefix** followed by a **Protobuf `Envelope`**:

- The length counts only the `Envelope` bytes (excluding the 4-byte prefix), up to **4 MiB** per frame.
- Any frame with length `0`, exceeding 4 MiB, or failing protobuf decoding closes the connection immediately.

### Frame types

| Frame | Direction | Purpose |
| --- | --- | --- |
| `HELLO` / `HELLO_ACK` | Component → Core / Core → Component | Authenticate token, negotiate protocol version and capabilities, deliver config and DB spec |
| `REGISTER` | Component → Core | Declare commands, events, RPCs, streaming RPCs, tools, hooks, and HTTP routes |
| `PREPARED` | Core → Component | Confirm preparation and persisted candidate state |
| `ACTIVATE` / `ACTIVATED` | Core → Component / Component → Core | Request activation after commit; confirm readiness after `OnReady` |
| `REQUEST` / `RESPONSE` | Bidirectional | Invocations and responses (including streaming chunks and final results) |
| `CANCEL` | Bidirectional | Request cancellation of an in-flight call |
| `EVENT` | Bidirectional | One-way notifications (broadcasts, Adapter inbound batches) |
| `STOPPING` | Core → Component | Instruct component to drain and shut down gracefully |
| `SESSION_ERROR` | Bidirectional | Report a fatal session-level error |

## Multiplexing, controlled reentrancy, and deadlines

Core invoking a Handler and a Handler calling Core services share `REQUEST` / `RESPONSE` frames on the same Wire Session:

- **Bidirectional multiplexing**: Calls are keyed by `(Session, direction, call_id)` and may run concurrently and complete out of order.
- **Controlled reentrancy**: Calls made from inside a Handler attach `parent_call_id` and `trace_id`, allowing Core to inherit caller identity, permissions, and conversation context.
- **Monotonic deadlines**: Every `REQUEST` carries an absolute `deadline`. Child calls cannot outlive their parent's deadline. Request continuations (`Continue`) receive a fresh Core-granted window so `core.wait` is not truncated by the original Handler deadline.
- **In-flight budgets**: Concurrent call count and total in-flight bytes are strictly bounded; exceeding limits fails fast without queueing.

## Cancellation, timeouts, and side effects

- `CANCEL` asks the peer to stop, but the peer may have already completed. Likewise, a timeout only means no reply arrived in time.
- **The wire layer never auto-retries side-effecting calls** (such as sending messages or invoking external tools). The SDK surfaces `CANCELLED`, `DEADLINE_EXCEEDED`, or `SendUnknown` so component logic can decide safely.

## Protocol versioning

AlonaBot uses Component Protocol **3.0**:

- Core checks major protocol version and required capabilities before install, startup, and rollback. Plugins, Adapters, Agents, and WebUIs with a backend process must match major version 3 (pure static WebUIs depend only on Admin API version).
- During `HELLO`, incompatible major versions are rejected with `FAILED_PRECONDITION: protocol major version mismatch`; differing minor versions negotiate down to the lower minor version.

## Core built-in services

Go SDK packages talk to Core through built-in `core.*` services over the Wire Session:

| Area | Capabilities | Go SDK |
| --- | --- | --- |
| Messaging | Send, edit, recall, format description, reply config | `c.Reply`, `c.Send`, `c.Stream`, `sdk/send`, `sdk/message` |
| Media & render | Media upload/download, Grants, render service settings | `sdk/media`, `sdk/render` |
| Archive & history | Archive queries, platform pulls, conversation storage | `sdk/history`, `sdk/conversation` |
| Services, pubsub & tools | Unary/streaming RPC, discovery, PubSub, tool list/invoke/policy/confirm | `sdk/rpc`, `sdk/pubsub`, `sdk/tool` |
| Continuations & jobs | Request continuation, `Wait`, dynamic scheduled tasks | `c.Continue`, `c.Wait`, `sdk/task` |
| Packages & config | List/install packages, config snapshots and Profiles | `sdk/packages`, `sdk/config` |
