---
title: Wire protocol
description: Communication between Core and component processes.
---

Use this reference when implementing components in another language or debugging communication. The Go SDK handles the protocol for Go components.

import WireFrame from "@site/static/img/diagrams/en/wire-frame.svg";

## Connection

Core establishes one connection after starting a component process:

| Transport | Behavior |
| --- | --- |
| TCP (default) | Core listens on a random localhost port; the component connects |
| Standard input/output | Component stdin and stdout carry protocol data |

**Keep stdout reserved for protocol data.** Write logs to stderr, as the SDK does.

Each process receives a random credential at startup and presents it immediately after connecting. Core verifies it before sending configuration or other data.

## Frames

The connection carries frames:

<div className="doc-diagram-scroll"><WireFrame className="doc-diagram" /></div>

A 4-byte unsigned big-endian length precedes each Protobuf `Envelope`. The length covers only the Envelope and is at most 4 MiB. Zero-length, oversized, or undecodable frames close the connection.

## Frame types

| Type | Direction | Purpose |
| --- | --- | --- |
| HELLO / HELLO_ACK | Component → Core / Core → component | Handshake and protocol version negotiation |
| REGISTER | Component → Core | Declare commands, events, RPCs, tools, and HTTP routes |
| PREPARED | Core → component | Confirm the prepared snapshot |
| ACTIVATE / ACTIVATED | Core → component / component → Core | Request activation after commit, acknowledge after readiness |
| REQUEST / RESPONSE | Both | Call and result |
| CANCEL | Both | Cancel an active call |
| EVENT | Both | Notification without a response |
| STOPPING | Core → component | Request shutdown |
| SESSION_ERROR | Both | Report an unrecoverable error |

## Calls

Handler calls and component requests to Core both use REQUEST and RESPONSE:

- Calls match on the Session, initiating direction, and call ID. The RESPONSE echoes that ID. Concurrent calls can complete in any order.
- Each REQUEST carries a deadline. Child calls cannot outlive the parent deadline.
- In-flight call count and total size have limits. New calls fail immediately when a limit is reached.

## Cancellation and timeouts

Cancellation asks the peer to stop, though work may already be complete. A timeout means the caller did not receive a result in time.

Calls with side effects, such as sending messages, are never retried automatically. The SDK returns cancellation and timeout errors for the caller to handle.

## Versioning

AlonaBot uses component protocol **3.0**. Core checks the protocol major version and required capabilities before installing, starting, or rolling back a process component. Plugins, adapters, Agent, and WebUI packages with backends must use this major version. A static WebUI only depends on the Admin API version.

Peers exchange versions during the handshake. Different major versions reject the connection; different minor versions negotiate the lower one. A major-version mismatch during the handshake returns `FAILED_PRECONDITION: protocol major version mismatch`.
