---
title: 调用大模型
description: 通过 Agent 使用大模型，不用自己管理密钥和接口。
---

插件不需要自己接大模型的 API。机器人主人在 [Agent](../usage/agent.md) 里配置好模型和密钥，所有插件通过 `sdk/llm` 共用。

## 生成文本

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

## 随请求发送图片

假设 `data` 是 PNG 字节。用 `sdk/media` 上传，再把引用放进 `llm.Message.Media`：

```go
ref, err := media.Upload(c, bytes.NewReader(data), "image/png")
if err != nil {
    return err
}
req := llm.Request{Messages: []llm.Message{{
    Role: llm.RoleUser, Text: "图中有哪些趋势？",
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

处理[收到的图片](media.md#接收图片)时，可直接使用 `Source.Incoming.Token`。每个附件必填 `Token` 和 `MIME`。需要工具循环时，改用 `agent.Run(c, agent.RunRequest{Input: req})`。两个入口都会自动授予 `@agent` 读取权限，`BeforeRun` 和 `BeforeRequest` 只看到媒体元数据。

[模型配置](../usage/agent.md#配置模型)中的 `input_modalities` 接受 `image`、`file`、`video`、`audio` 四种值。`llm.Generate` 和 `agent.Run` 目前只处理图片附件，其他类型返回 `errcode.FailedPrecondition`。

只有消息角色为 `user` 且模型声明支持 `image` 时，Agent 才直接传图。其他情况下，Agent 用 `image_caption_model` 转述图片；缺少可用的转述模型时，返回 `errcode.FailedPrecondition`。

## 模型与生成参数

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

| 字段 | 含义 |
| --- | --- |
| `System` | 系统提示，设定模型的角色和要求 |
| `Messages` | 对话历史，`Role` 是 `user` 或 `assistant`，最后一条是这次的问题 |
| `Model` | 指定模型。不填时用机器人主人设置的缺省模型 |
| `MaxOutputTokens` | 回答的长度上限。不填时用模型的设置 |

返回的 `resp.Model` 是实际使用的模型。

## 没有配置模型时

机器人主人没有安装 Agent 或没有配置模型时，调用返回错误。给用户一个明确的提示：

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

机器人主人也可以只允许部分插件调用模型。不在名单里时错误码是 `PERMISSION_DENIED`。

## 保存对话历史

多轮对话需要把之前说过的话再传给模型。`sdk/conversation` 帮你按顺序保存：

```go
import (
	"encoding/json"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/conversation"
	"github.com/AlonaBot/AlonaBot/sdk/llm"
)

func chat(c *sdk.CommandContext, text string) error {
	key := c.Session() + "|" + c.User()

	// 取出历史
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

	// 提问
	question := llm.Message{Role: llm.RoleUser, Text: text}
	resp, err := llm.Generate(c, llm.Request{Messages: append(history, question)})
	if err != nil {
		return err
	}

	// 保存这一轮
	answer := llm.Message{Role: llm.RoleAssistant, Text: resp.Text}
	q, _ := json.Marshal(question)
	a, _ := json.Marshal(answer)
	if _, err := conversation.Append(c, key, q, a); err != nil {
		return err
	}
	return c.Reply(resp.Text)
}
```

`key` 决定哪些消息算同一段对话。上面按「会话 + 用户」区分，所以群里每个人有各自的上下文。清空用 `conversation.Clear(c, key)`。

历史越长，每次调用越慢、越贵。实际使用时只取最近的若干条。

## 测试

测试里用一个假的模型，不需要密钥，也不联网：

```go
func TestAsk(t *testing.T) {
	h := plugintest.New(t).Plugin(New()).LLM(func(_ context.Context, _ llm.Request) (llm.Response, error) {
		return llm.Response{Text: "42", Model: "fake"}, nil
	}).Start()
	alice := plugintest.User{ID: "alice"}
	h.Text(plugintest.Private(alice.ID), alice, "/ask What is the answer?").RequireReply(t, "42")
}
```

想检查插件传给模型的内容，为回调的请求参数命名并存下来再断言。

## 工具循环

需要模型调用工具时，通过 `sdk/agent` 的 `agent.Run` 传入 `agent.RunRequest`。其中 `Input` 使用同一 `llm.Request`，`Tools` 指定工具目录；返回 `Text`、模型与工具步骤，以及各步的完整错误。流式运行使用 `agent.RunStream`。

`sdk/agent/goal` 用于创建持久目标，并查询状态、暂停、恢复或取消执行；目标按可验证条件验收。
