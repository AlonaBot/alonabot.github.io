---
title: Event routing, backpressure, and delivery
description: How a message moves through inbound verification, admission budgets, hooks, command matching, outbound preflight, and archiving.
---

import MessageJourney from "@site/src/components/MessageJourney";

This page traces the end-to-end Core pipeline for an inbound message and its outbound reply: how Core rebuilds trusted identity, bounds queue pressure, resolves routing precedence, checks platform formats before sending, and records confirmed history.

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
| 1 | **Conversation access & Core roles** | Applies effective Profile access rules to decide if this conversation may trigger the bot, and computes `user` / `admin` roles from Core's `admins` settings. If archiving is enabled for the Profile, inbound messages are written to `history.sqlite`. |
| 2 | **PreEvent hooks** | Runs active plugins' inbound hooks ordered by ascending `Priority`. Hooks may rewrite the business payload or call `c.StopPropagation()` to halt dispatch. |
| 3 | **Pending multi-turn `Wait`** | If a plugin is awaiting the next message from the same actor in the same conversation inside a continuation, matching messages are claimed here and skip command matching. |
| 4 | **Command matching & argument binding** | Splits command paths using the conversation's effective prefixes, checks static permissions and dynamic `AvailableWhen`, and binds arguments from the Handler signature or struct tags. |
| 5 | **Text, regex, and event routes** | Unconsumed messages continue to text, regex, Raw, and general event subscribers. |

If the matched plugin is `SUSPENDED`, Core's Waker starts its process and waits for `ACTIVATED`, **re-checks generation, route snapshot, and command permissions** (in case state changed while waking), issues scoped media read grants for the receiving Wire Session, and invokes the Handler.

## Outbound preflight, hooks, and unified receipts

Calls to `c.Reply`, `c.Send`, `c.SendTo`, and `c.Stream` all flow through Core's message service:

1. **Send policy & target check**: Verifies the caller may send to the target conversation. For default replies (`Reply`, return values, `Stream`, or `ReplyConfig: true`), applies the Profile's mention, quote, and prefix rules to the first configured reply in the invocation.
2. **`BeforeSend` hooks**: Runs outbound hooks in priority order to inspect or rewrite the message chain.
3. **Capability & format preflight**: Uses the target instance's declared capabilities, Format Policy, and text limits to split independent segments and attach dependent segments (quotes, buttons) or degrade unsupported formats.
4. **Capacity reservation & single send**: Reserves `AfterSend` queue capacity before touching the Adapter—if reservation fails, Core returns an error with zero platform side effects. Once reserved, Core invokes the Adapter **once** and never auto-retries.
5. **Unified Receipt**: Summarizes physical operations and logical status:
   - **`SendAccepted`**: Platform confirmed delivery and returned message handles; streaming replies advance their confirmed `Accepted` prefix only on `SendAccepted`.
   - **`SendUnknown`**: Request timed out or aborted with uncertain platform outcome; leaves `Accepted` unchanged and sets `Unknown: true` so the plugin decides what to do.
6. **Asynchronous `AfterSend`**: Receipts return to the plugin immediately; `AfterSend` hooks observe in a separate background task so slow observers never delay user replies.

## Message archive and recall tombstones

When a conversation's effective Profile enables **Message Archive**, Core stores shared history in `history.sqlite`:

- **Scope**: Stores inbound messages, platform-confirmed outbound content, and results of explicit **Platform Pulls**. Unconfirmed failed sends are never recorded as confirmed history.
- **Separate cursors**: Local archive queries use archive cursors while upstream platform pulls use platform pagination tokens.
- **Recall tombstones**: When a message is recalled, Core removes its body and writes a tombstone storing only conversation and message identifiers. Tombstones outlive body retention so late replays or platform pulls cannot resurrect deleted text.
