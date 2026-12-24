---
title: 调用大模型
description: 通过 sdk/ai 复用 Agent 托管的模型与密钥，进行文本生成、向量化、重排、语音、判断与多轮对话。
---

机器人主人在 [Agent](../usage/agent.md) 中集中配置模型与密钥，所有插件通过 `sdk/ai` 下的包共享调用，无需自行管理 API 凭据。

## 生成文本 {#generate-text}

调用 `llm.Generate` 向缺省模型发送消息并获取完整回复；未安装 Agent 或未配置模型时返回 `errcode.Unavailable`，插件不在允许名单时返回 `errcode.PermissionDenied`：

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

## 流式生成

需要逐步接收输出时调用 `llm.GenerateStream(ctx, req, onDelta)`。回调按序收到 `llm.Delta`（`RequestID`、`Sequence`、`Text`），返回错误会取消请求，传 `nil` 返回 `errcode.InvalidArgument`。中途失败时 `resp.Text` 仅包含已被回调接受的片段：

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

若需把增量文本实时展示到聊天窗口，可结合 [消息发送与流式输出](messaging.md) 中的 `c.Stream`。

## 文本向量化（Embed）

`embed.Text` 将非空字符串切片转为一一对应的向量。省略 `Model` 时使用 Agent 的 `embedding_model`（未配置返回 `errcode.FailedPrecondition`），输入为空或模型非法返回 `errcode.InvalidArgument`；用量记录失败时可能同时返回向量与错误，需一并检查 `resp.Vectors`：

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

## 重排、语音与判断

这些包同样通过 Agent 调用模型，请求中必须用 `Model` 写明模型名：

| 函数 | 用途 |
| --- | --- |
| `rerank.Documents`（`sdk/ai/rerank`） | 按与查询的相关度给文本排序，用结果中的 `Index` 找回原文 |
| `speech.Transcribe`（`sdk/ai/speech`） | 将语音转成文字，自动授予 Agent 读取音频的权限 |
| `speech.Synthesize`（`sdk/ai/speech`） | 将文字读成语音，返回的音频可直接发送 |
| `decide.Ask`（`sdk/ai/decide`） | 对同一段输入回答是非、选项或评分问题，先检查 `Refused` 再读结果 |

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

## 随请求发送图片

通过 `sdk/media` 上传图片（或直接复用[收到的图片](media.md)的 `Source.Incoming.Token`）后填入 `llm.Message.Media`，每项必填 `Token` 与 `MIME`。`llm.Generate` 会自动授予 `@agent` 读取权限；模型模态配置与图片转述规则见[配置模型](../usage/agent.md#配置模型)：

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

## 模型与生成参数

指定 `Model` 时，可设置 `Fallback: true` 允许在该模型失败后回退到 Agent 备用链（留空 `Model` 时始终启用备用链），实际使用的模型名见 `resp.Model`：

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

| 字段 | 说明 |
| --- | --- |
| `System` | 系统提示，设定角色与约束 |
| `Messages` | 对话列表（至少一条），`Role` 为 `llm.RoleUser` 或 `llm.RoleAssistant` |
| `Model` | 指定模型名；留空使用 Agent 缺省 `chat_model` |
| `Fallback` | 指定了 `Model` 且失败时是否尝试备用模型链 |
| `MaxOutputTokens` | 输出 Token 上限；`0` 使用模型默认限制 |

## 保存对话历史 {#保存对话历史}

`sdk/conversation` 为插件按 `key` 持久化私有的 JSON 对象序列，提供 `List`、`Append` 和 `Clear`（共享聊天归档见[消息历史归档](history.md)）：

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

## 测试

在 `plugintest` 中注入假模型，无需密钥或网络即可测试：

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

## 下一步

需要模型自动调用工具（`agent.Run` / `agent.RunStream`）、自动投递的主动对话轮次（`turn.Run`）或读取会话上下文（`agent.GetContext`），请参阅 [Agent SDK](agent-sdk.md)。
