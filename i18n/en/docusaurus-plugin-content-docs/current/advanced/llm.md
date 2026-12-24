---
title: Calling Models
description: Use centrally managed models via sdk/ai for text generation, embeddings, reranking, speech, decisions, and multi-turn history.
---

Bot owners configure models and credentials in [Agent](../usage/agent.md); all plugins share access through the packages under `sdk/ai` without managing API keys themselves.

## Generate text {#generate-text}

Call `llm.Generate` to get a complete response from the default model. Missing or unconfigured Agents return `errcode.Unavailable`; disallowed plugins receive `errcode.PermissionDenied`:

```go title="generate.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()
	type AskArgs struct {
		Question string `arg:"question,raw"`
	}
	p.Command("ask").Handle(func(c *sdk.CommandContext, args AskArgs) error {
		resp, err := llm.Generate(c, llm.Request{
			Messages: []llm.Message{{Role: llm.RoleUser, Text: args.Question}},
		})
		if errcode.Of(err) == errcode.Unavailable {
			return c.Reply("AI is not configured on this bot.")
		}
		if err != nil {
			return err
		}
		return c.Reply(resp.Text)
	})
	return p
}
```

## Streaming generation

Call `llm.GenerateStream(ctx, req, onDelta)` to receive `llm.Delta` chunks (`RequestID`, `Sequence`, `Text`) in order. Returning an error from `onDelta` cancels the call; passing `nil` returns `errcode.InvalidArgument`. On mid-stream failure, `resp.Text` holds only deltas accepted by `onDelta`:

```go title="stream.go"
package plugin

import (
	"log/slog"
	"strings"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
)

func askStream(c *sdk.CommandContext, question string) error {
	var out strings.Builder
	req := llm.Request{
		Messages: []llm.Message{{Role: llm.RoleUser, Text: question}},
	}
	resp, err := llm.GenerateStream(c, req, func(delta llm.Delta) error {
		out.WriteString(delta.Text)
		return nil
	})
	if err != nil {
		if out.Len() > 0 {
			_ = c.Reply(out.String())
		}
		return err
	}
	slog.Info("stream completed", "model", resp.Model, "bytes", len(resp.Text))
	return c.Reply(resp.Text)
}
```

To stream chunks live into chat, pair `llm.GenerateStream` with `c.Stream` in [Messaging and Streaming](messaging.md).

## Embeddings (Embed)

`embed.Text` converts non-empty strings into vectors in input order. Omitting `Model` uses Agent's `embedding_model` (`errcode.FailedPrecondition` if missing); empty inputs or an invalid model return `errcode.InvalidArgument`. Check `resp.Vectors` even when `err != nil` in case usage recording failed after computing vectors:

```go title="embed.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/embed"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
)

func embedNotes(c *sdk.CommandContext) error {
	resp, err := embed.Text(c, embed.Request{
		Inputs: []string{"buy milk", "buy juice"},
	})
	if errcode.Of(err) == errcode.FailedPrecondition {
		return c.Reply("No embedding model is configured on Agent.")
	}
	if err != nil && len(resp.Vectors) == 0 {
		return err
	}
	return c.Reply(fmt.Sprintf("Model %s returned %d vectors (dim %d).",
		resp.Model, len(resp.Vectors), len(resp.Vectors[0])))
}
```

## Reranking, speech, and decisions

These packages also call models through Agent. Every request must name a model in `Model`:

| Function | Purpose |
| --- | --- |
| `rerank.Documents` (`sdk/ai/rerank`) | Rank texts by relevance to a query; use `Index` in each result to find the original text |
| `speech.Transcribe` (`sdk/ai/speech`) | Turn speech into text; read access to the audio is granted to Agent automatically |
| `speech.Synthesize` (`sdk/ai/speech`) | Read text aloud; the returned audio can be sent directly |
| `decide.Ask` (`sdk/ai/decide`) | Answer yes/no, choice, or score questions about one input; check `Refused` before reading an answer |

```go title="rerank.go"
package plugin

import (
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/rerank"
)

func bestMatch(c *sdk.CommandContext, query string) error {
	docs := []string{"Train timetable", "Bus fares"}
	resp, err := rerank.Documents(c, rerank.Request{Query: query, Documents: docs, Model: "search"})
	if err != nil {
		return err
	}
	return c.Reply(docs[resp.Results[0].Index])
}
```

## Send images with a request

Upload an image with `sdk/media` (or reuse `Source.Incoming.Token` from [incoming media](media.md)) and attach it to `llm.Message.Media` with required `Token` and `MIME`. `llm.Generate` grants read access to `@agent` automatically; see [Configure models](../usage/agent.md#configure-models) for modality and captioning rules:

```go title="vision.go"
package plugin

import (
	"bytes"
	"os"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
	"github.com/AlonaBot/AlonaBot/sdk/media"
)

func describeChart(c *sdk.CommandContext, chartPath string) error {
	data, err := os.ReadFile(chartPath)
	if err != nil {
		return err
	}
	ref, err := media.Upload(c, bytes.NewReader(data), "image/png")
	if err != nil {
		return err
	}
	resp, err := llm.Generate(c, llm.Request{
		Messages: []llm.Message{{
			Role: llm.RoleUser,
			Text: "Summarize the key trends in this chart.",
			Media: []ai.MediaPart{{
				Token:    ref.Token,
				MIME:     "image/png",
				Size:     uint64(len(data)),
				Filename: "chart.png",
			}},
		}},
	})
	if err != nil {
		return err
	}
	return c.Reply(resp.Text)
}
```

## Model and generation options

When setting an explicit `Model`, set `Fallback: true` to fall back to Agent's fallback chain on failure (an empty `Model` always uses the fallback chain). `resp.Model` reports the model actually used:

```go title="options.go"
package plugin

import (
	"fmt"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
)

func askWithModel(c *sdk.CommandContext, question string) error {
	resp, err := llm.Generate(c, llm.Request{
		System: "You are a concise assistant. Answer in one sentence.",
		Messages: []llm.Message{
			{Role: llm.RoleUser, Text: "What is Go?"},
			{Role: llm.RoleAssistant, Text: "Go is a programming language created at Google."},
			{Role: llm.RoleUser, Text: question},
		},
		Model:           "fast-chat",
		Fallback:        true,
		MaxOutputTokens: 200,
	})
	if err != nil {
		return err
	}
	return c.Reply(fmt.Sprintf("[%s] %s", resp.Model, resp.Text))
}
```

| Field | Meaning |
| --- | --- |
| `System` | System prompt defining role and constraints |
| `Messages` | Non-empty conversation history with `llm.RoleUser` or `llm.RoleAssistant` |
| `Model` | Explicit model name; empty uses Agent's default `chat_model` |
| `Fallback` | Try Agent's fallback chain if an explicit `Model` fails |
| `MaxOutputTokens` | Maximum output tokens; `0` uses the model's configured limit |

## Store conversation history {#store-conversation-history}

`sdk/conversation` persists ordered JSON entries private to your plugin under a `key`, providing `List`, `Append`, and `Clear` (for shared chat archives, see [Message History Archive](history.md)):

```go title="conversation.go"
package plugin

import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
	"github.com/AlonaBot/AlonaBot/sdk/conversation"
)

func registerChatCommands(p *sdk.Plugin) {
	p.Command("chat").Handle(func(c *sdk.CommandContext, text string) error {
		key := c.Session() + "|" + c.User()
		entries, _, _, err := conversation.List(c, key, 0)
		if err != nil {
			return err
		}
		var messages []llm.Message
		for _, e := range entries {
			var m llm.Message
			if err := json.Unmarshal(e.Entry, &m); err != nil {
				return err
			}
			messages = append(messages, m)
		}

		question := llm.Message{Role: llm.RoleUser, Text: text}
		resp, err := llm.Generate(c, llm.Request{Messages: append(messages, question)})
		if err != nil {
			return err
		}

		answer := llm.Message{Role: llm.RoleAssistant, Text: resp.Text}
		q, err := json.Marshal(question)
		if err != nil {
			return err
		}
		a, err := json.Marshal(answer)
		if err != nil {
			return err
		}
		if _, err := conversation.Append(c, key, q, a); err != nil {
			return err
		}
		return c.Reply(resp.Text)
	})

	p.Command("chat", "reset").Handle(func(c *sdk.CommandContext) error {
		key := c.Session() + "|" + c.User()
		if err := conversation.Clear(c, key); err != nil {
			return err
		}
		return c.Reply("Conversation history cleared.")
	})
}
```

## Testing

Provide a mock LLM callback in `plugintest` to test without credentials or network access:

```go title="llm_test.go"
package plugin_test

import (
	"context"
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk/ai/llm"
)

func TestAsk(t *testing.T) {
	h := plugintest.New(t).Plugin(New()).LLM(func(_ context.Context, _ llm.Request) (llm.Response, error) {
		return llm.Response{Text: "42", Model: "fake"}, nil
	}).Start()
	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/ask What is the answer?").RequireReply(t, "42")
}
```

## Next steps

For model tool loops (`agent.Run` / `agent.RunStream`), automatically delivered conversation turns (`turn.Run`), and session context inspection (`agent.GetContext`), see [Agent SDK](agent-sdk.md).
