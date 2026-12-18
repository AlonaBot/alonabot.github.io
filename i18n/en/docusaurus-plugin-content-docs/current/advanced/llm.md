---
title: Calling models
description: Use models through Agent with centrally managed credentials and APIs.
---

Bot owners configure models and credentials in [Agent](../usage/agent.md). Plugins share access through `sdk/llm`.

## Generate text

```go
func New() *sdk.Plugin {
    p := sdk.NewPlugin()
    type AskArgs struct {
        Question string `arg:"question,raw"`
    }
    p.Command("ask").Handle(func(c *sdk.CommandContext, args AskArgs) error {
        resp, err := llm.Generate(c, llm.Request{Messages: []llm.Message{{Role: llm.RoleUser, Text: args.Question}}})
        if err != nil {
            return err
        }
        return c.Reply(resp.Text)
    })
    return p
}
```

```text
> /ask What is the capital of France?
The capital of France is Paris.
```

## Send an image with a request

Given PNG bytes in `data`, upload them with `sdk/media` and pass the reference in `llm.Message.Media`:

```go
ref, err := media.Upload(c, bytes.NewReader(data), "image/png")
if err != nil {
    return err
}
req := llm.Request{Messages: []llm.Message{{
    Role: llm.RoleUser, Text: "What trends does the chart show?",
    Media: []llm.MediaPart{{
        Token: ref.Token, MIME: "image/png",
        Size: uint64(len(data)), Filename: "chart.png",
    }},
}}}
resp, err := llm.Generate(c, req)
if err != nil {
    return err
}
return c.Reply(resp.Text)
```

For an [incoming image](media.md), reuse `Source.Incoming.Token`. Each attachment requires `Token` and `MIME`. For a tool loop, use `agent.Run(c, agent.RunRequest{Input: req})` instead. Both calls automatically grant `@agent` read access. `BeforeRun` and `BeforeRequest` see only media metadata.

The [model configuration](../usage/agent.md#configure-models) accepts four values for `input_modalities`: `image`, `file`, `video`, and `audio`. `llm.Generate` and `agent.Run` currently process only image attachments and return `errcode.FailedPrecondition` for other attachment types.

Agent sends images directly only when the message role is `user` and the model declares `image` support. Otherwise, Agent uses `image_caption_model` to describe the image and returns `errcode.FailedPrecondition` if no suitable caption model is available.

## Models and generation parameters

```go
	resp, err := llm.Generate(c, llm.Request{
		System: "You are a concise assistant. Answer in one sentence.",
		Messages: []llm.Message{
			{Role: llm.RoleUser, Text: "What is Go?"},
			{Role: llm.RoleAssistant, Text: "Go is a programming language created at Google."},
			{Role: llm.RoleUser, Text: "Who created it?"},
		},
		MaxOutputTokens: 200,
	})
	if err != nil {
		return err
	}
	return c.Reply(resp.Text)
```

| Field | Meaning |
| --- | --- |
| `System` | System prompt defining the model's role and instructions |
| `Messages` | Conversation history; `Role` is `user` or `assistant`, with the current question last |
| `Model` | Model selection; defaults to the owner's configured model |
| `MaxOutputTokens` | Output token limit; defaults to model settings |

`resp.Model` identifies the model actually used.

## Handle missing configuration

Calls return an error when Agent is absent or no model is configured. Give the user a clear message:

```go
	resp, err := llm.Generate(c, llm.Request{Messages: []llm.Message{{Role: llm.RoleUser, Text: question}}})
	if errcode.Of(err) == errcode.Unavailable {
		return c.Reply("AI is not configured on this bot.")
	}
	if err != nil {
		return err
	}
	return c.Reply(resp.Text)
```

Owners can restrict model access to selected plugins. Other plugins receive `PERMISSION_DENIED`.

## Store conversation history

Pass earlier messages to the model for multi-turn conversations. `sdk/conversation` stores them in order:

```go
import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/conversation"
	"github.com/AlonaBot/AlonaBot/sdk/llm"
)

func chat(c *sdk.CommandContext, text string) error {
	key := c.Session() + "|" + c.User()

	// Load history
	entries, _, _, err := conversation.List(c, key, 0)
	if err != nil {
		return err
	}
	var history []llm.Message
	for _, e := range entries {
		var m llm.Message
		if err := json.Unmarshal(e.Entry, &m); err != nil {
			return err
		}
		history = append(history, m)
	}

	// Ask the model
	question := llm.Message{Role: llm.RoleUser, Text: text}
	resp, err := llm.Generate(c, llm.Request{Messages: append(history, question)})
	if err != nil {
		return err
	}

	// Save this turn
	answer := llm.Message{Role: llm.RoleAssistant, Text: resp.Text}
	q, _ := json.Marshal(question)
	a, _ := json.Marshal(answer)
	if _, err := conversation.Append(c, key, q, a); err != nil {
		return err
	}
	return c.Reply(resp.Text)
}
```

`key` groups messages into a conversation. The example uses session and user, giving each group member a separate context. Clear it with `conversation.Clear(c, key)`.

Longer histories increase latency and cost. Retrieve only the recent entries you need.

## Testing

Use a fake model in tests, without credentials or network access:

```go
func TestAsk(t *testing.T) {
	h := plugintest.New(t).Plugin(New()).LLM(func(_ context.Context, _ llm.Request) (llm.Response, error) {
		return llm.Response{Text: "42", Model: "fake"}, nil
	}).Start()
	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/ask What is the answer?").RequireReply(t, "42")
}
```

Capture `req` inside this function to assert what the plugin sends to the model.

## Tool loop

For model tool calls, pass an `agent.RunRequest` to `agent.Run` from `sdk/agent`. `Input` uses the same `llm.Request`, and `Tools` selects the tool catalog. Results include `Text`, model and tool steps, and each step's full error. Use `agent.RunStream` for streaming.

Use `sdk/agent/goal` to create persistent goals, inspect status, and pause, resume, or cancel execution. Goals are accepted against verifiable conditions.
