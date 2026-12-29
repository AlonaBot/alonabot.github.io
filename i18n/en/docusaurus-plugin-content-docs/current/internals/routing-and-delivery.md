---
title: Event routing, backpressure, and delivery
description: How a message moves through inbound verification, admission budgets, hooks, command matching and outbound preflight.
---

import MessageJourney from "@site/src/components/MessageJourney";

This page traces the end-to-end Core pipeline for an inbound message and its outbound reply: how Core rebuilds trusted identity, bounds queue pressure, resolves routing precedence and checks platform formats before sending.

## Message walkthrough

Suppose a user sends `/todo add buy milk` in Telegram while the `todo` plugin is hibernating:

<MessageJourney />

## Inbound checks and trusted identity rebuild

When a chat platform pushes an update, the Adapter converts it into a standard event and submits it over its Wire Session. Before any business logic runs, Core performs three mandatory checks:

1. **Instance ownership**: Confirms the declared Adapter instance belongs to the authenticated Adapter Session, blocking cross-instance spoofing.
2. **Cursor persistence**: Persists the platform receive cursor so restarts do not re-process already acknowledged updates.
3. **Trusted field rebuild and trace root**: Core assigns the event ID, canonical actor identity (`Actor`), conversation identifier (`SID`, formatted `instance:type:chatID[#topic]`), and `trace_id`, and rewrites platform permission fields. Downstream handlers rely exclusively on Core-rebuilt fields.

## Admission budgets and FIFO dispatch

The Wire Session read loop **never runs Handlers directly**. Verified events pass through Router admission first:

- **Three-way budgets**: Immediate checks against queue item count, byte budget, and global dispatch capacity.
- **Fast-fail backpressure**: When budgets are exhausted, Core immediately returns `queue full` so the Adapter records a drop without stalling heartbeats or management traffic.
- **FIFO ordering**: Admitted events move to dispatch goroutines in FIFO order to keep per-conversation handling predictable.

## Dispatch precedence

Inside the dispatch pipeline, Core evaluates stages in strict order:

| Order | Stage | Behavior and short-circuit rules |
| --- | --- | --- |
| 1 | **Conversation access & Core roles** | Applies effective Profile access rules to decide if this conversation may trigger the bot, and computes `user` / `admin` roles from Core's `admins` settings. |
| 2 | **BeforeEvent hooks** | Runs active plugins' inbound hooks ordered by ascending `Priority`. Hooks may rewrite the business payload or call `c.StopPropagation()` to halt dispatch. |
| 3 | **Pending multi-turn `Wait`** | If a plugin is awaiting the next message from the same actor in the same conversation inside a continuation, matching messages are claimed here and skip command matching. |
| 4 | **Command matching & argument binding** | Splits command paths using the conversation's effective prefixes, checks static permissions and dynamic `AvailableWhen`, and binds arguments from the Handler signature or struct tags. |
| 5 | **Text and regex matchers** | Run only if no command path matched. |
| 6 | **Message events** | If propagation continues, Agent runs first, followed by the other `OnMessage` subscribers. |

If the matched plugin is `SUSPENDED`, Core's Waker starts its process and waits for `ACTIVATED`, **re-checks generation, route snapshot, and command permissions** (in case state changed while waking), issues scoped media read grants for the receiving Wire Session, and invokes the Handler.

## Outbound preflight, hooks, and unified receipts

Calls to `c.Reply`, `c.Send`, `c.SendTo`, and `c.Stream` all flow through Core's message service:

1. **Check the target and apply delivery settings.** Core verifies send permissions. Only the first configured command reply receives automatic mentions, quotes and prefixes. Event replies and `Stream` still use the long-message forwarding threshold.
2. **`BeforeSend` hooks**: Runs outbound hooks in priority order to inspect or rewrite the message chain.
3. **Capability & format preflight**: Uses the target instance's declared capabilities, Format Policy, and text limits to split independent segments and attach dependent segments (quotes, buttons) or degrade unsupported formats.
4. **Capacity reservation & single send**: Reserves `AfterSend` queue capacity before touching the Adapter—if reservation fails, Core returns an error with zero platform side effects. Once reserved, Core invokes the Adapter **once** and never auto-retries.
5. **Unified Receipt**: Summarizes physical operations and logical status:
   - **`SendAccepted`**: Platform confirmed delivery and returned message handles; streaming replies advance their confirmed `Accepted` prefix only on `SendAccepted`.
   - **`SendUnknown`**: Request timed out or aborted with uncertain platform outcome; leaves `Accepted` unchanged and sets `Unknown: true` so the plugin decides what to do.
6. **Asynchronous `AfterSend`**: Receipts return to the plugin immediately; `AfterSend` hooks observe in a separate background task so slow observers never delay user replies.
