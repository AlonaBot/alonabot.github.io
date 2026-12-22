---
title: 独立运行 Adapter
description: 用单个平台账号收发消息，或通过 HTTP 发送告警。
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

只需要收发消息时，用 `sdk/adapter` 启动一个账号。需要命令、权限或插件时，使用[嵌入 Core](embedded.md#嵌入已有-go-应用)。Go 版本按适配器工程的 `go.mod` 要求选择。同一个机器人账号只在一个节点启动。

## 在 Go 应用中使用

下面用支持组件协议 3 的 Telegram Adapter `v0.6.0` 举例。在 Go module 中固定兼容版本的依赖后，调用时传入账号配置，如 `map[string]any{"token": token}`。示例将数据保存在 `./bot-data`，省略 `DataDir` 则使用停止后删除的临时目录。该目录保存接收游标和适配器文件。

```sh
go get github.com/AlonaBot/alonabot-adapter-telegram@v0.6.0 github.com/AlonaBot/AlonaBot@v0.6.0
```

```go
import (
	"context"
	"log/slog"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/message"
	telegram "github.com/AlonaBot/alonabot-adapter-telegram"
)

func startAdapter(ctx context.Context, account map[string]any) (*adapter.Bot, error) {
	return adapter.NewBot(telegram.New()).
		Instance("mybot", account).
		DataDir("./bot-data").
		OnEvent(func(_ context.Context, event *message.Event) {
			slog.Info("received event", "session", event.Session)
		}).
		Start(ctx)
}

func notify(ctx context.Context, bot *adapter.Bot, sid string) (*message.SendResult, error) {
	return bot.Send(ctx, sid, message.Text("Service recovered"))
}
```

- `Send` 按会话 SID 选择目标，例如 `mybot:private:123456`。收到事件后可以直接使用 `event.Session`。发送出错时也保留已有回执，避免重发已送达的部分。媒体使用适配器支持的 HTTPS URL 或内联 base64，按钮使用链接。
- 用 `OnEvent` 接收事件。省略时，`Start` 丢弃事件。
- 主动停止用 `bot.Stop(stopCtx)`。也可取消启动 context 并用 `bot.Wait()` 等待。接收被永久中断时，`Wait` 返回原因。停止等待超时后仍可调用 `Wait` 取得清理结果。
- QQ webhook 与 OneBot 11 反向 WebSocket 需要在宿主 HTTP 服务中挂载 `Handler`。以下示例挂在 `/bot/`，QQ 回调为 `/bot/webhook/mybot`，OneBot 11 反向连接为 `/bot/ws/mybot`。平台回调使用各自的平台认证。

```go
mux.Handle("/bot/", http.StripPrefix("/bot", bot.Handler(apiToken)))
```

## 从命令行运行

在官方 Adapter 源码目录创建 `bot.json`。下面是 Telegram 的配置，`config` 内填平台凭据，外层 `token` 是 HTTP API 的独立凭据，必须非空。自行编写入口时也可以调用 `Listen(addr, token)`，同时提供监听地址和非空 HTTP token。`bot.json` 含凭据，留在运行环境，别提交到仓库。

```json title="bot.json"
{
  "instance": "mybot",
  "config": {"token": "<Telegram bot token>"},
  "listen": "127.0.0.1:8090",
  "token": "<HTTP API token>"
}
```

```sh
go run ./cmd/alonabot-adapter-telegram
```

QQ 和 OneBot 11 各用自己的账号配置及入口目录。参见 [QQ](https://github.com/AlonaBot/alonabot-adapter-qq/blob/main/docs/development.md#run-standalone) 和 [OneBot 11](https://github.com/AlonaBot/alonabot-adapter-onebot11/blob/main/docs/development.md#run-the-adapter-directly)。

这些入口调用 `adapter.NewBot(telegram.New()).Run()` 或相应平台的构造函数。`Run` 读取工作目录的 `bot.json`，监听地址默认是 `127.0.0.1:8090`，保存状态到 `data/`，向标准输出打印收到的事件。按 Ctrl-C 停止。

也可在 Go 代码中提供账号与监听设置。导入 `os`，在 `main` 中调用以下函数并处理返回的错误。代码传入 `Instance` 时，`Run` 只使用代码里的配置。

```go
func runAdapter() error {
	return adapter.NewBot(telegram.New()).
		Instance("mybot", map[string]any{"token": os.Getenv("TELEGRAM_BOT_TOKEN")}).
		Listen("127.0.0.1:8090", os.Getenv("BOT_API_TOKEN")).
		Run()
}
```

`Listen(addr, token)` 要求两个值都非空，调用一次即可。它可以覆盖 `bot.json` 的地址和 HTTP token。用代码提供账号时，省略 `Listen` 就不开放 HTTP；QQ webhook 和 OneBot 11 反向 WebSocket 需要此监听。由宿主管理 HTTP 时，直接调用 `Start` 并挂载 `Handler`。在调用过 `Listen` 的建造者上使用 `Start` 会返回错误。

## HTTP 接口

`Run` 的监听和 `bot.Handler(apiToken)` 都提供以下接口。加上 `Authorization: Bearer <HTTP API token>`。传空 token 给 `Handler` 会关闭这三个接口。

| 接口 | 请求与结果 |
| --- | --- |
| `POST /send` | JSON 正文含 `to`（会话 SID）与 `text`。返回发送回执 `result` 及失败时的 `error`。 |
| `GET /operations` | 列出操作名称、版本、作用域和参数及结果的 Schema。 |
| `POST /call` | JSON 正文含 `name`、`version`、`params`，并按作用域填写 `instance`（账号操作）或 `to`（会话操作）。检查响应里的 `payload` 和 `error`；平台错误也可能随 HTTP 200 返回。 |

把 `BOT_API_TOKEN` 设成监听所用的 HTTP token，并把 SID 换成机器人可达的会话：

<Tabs groupId="shell">
<TabItem value="unix" label="Linux / macOS">

```sh
curl --fail-with-body http://127.0.0.1:8090/send \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"to":"mybot:private:123456","text":"Service recovered"}'
curl --fail-with-body http://127.0.0.1:8090/operations \
  -H "Authorization: Bearer $BOT_API_TOKEN"
curl --fail-with-body http://127.0.0.1:8090/call \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"telegram.get_chat","version":1,"to":"mybot:private:123456","params":{}}'
```

</TabItem>
<TabItem value="powershell" label="Windows (PowerShell)">

```powershell
$headers = @{ Authorization = "Bearer $env:BOT_API_TOKEN" }
Invoke-RestMethod http://127.0.0.1:8090/send -Method Post -Headers $headers -ContentType "application/json" -Body '{"to":"mybot:private:123456","text":"Service recovered"}'
Invoke-RestMethod http://127.0.0.1:8090/operations -Headers $headers
Invoke-RestMethod http://127.0.0.1:8090/call -Method Post -Headers $headers -ContentType "application/json" -Body '{"name":"telegram.get_chat","version":1,"to":"mybot:private:123456","params":{}}'
```

</TabItem>
</Tabs>

## 接入 Uptime Kuma

Kuma 与 Bot 共享回环网络时，可以直接访问 `http://127.0.0.1:8090/send`。Kuma 在桥接网络的容器内时，保留 Bot 的回环监听，在 Bot 宿主上运行反向代理。让代理监听容器可达的宿主地址，将 `POST /send` 转发到 `http://127.0.0.1:8090/send`，并保留 `Authorization` 请求头。跨主机时使用 HTTPS 访问代理。

1. 在 Uptime Kuma 中新增通知，类型选 **Webhook**，方法选 **POST**。将 **Post URL** 设为直连地址，或容器可访问的代理地址加 `/send`。
2. 将请求正文选为自定义，填入下面的模板。将 `to` 换成实际会话 SID。`json` 过滤器为告警文本添加 JSON 引号并转义。
3. 打开附加请求头，填入下面的 JSON 并替换 HTTP token。点击 **Test**，在目标会话中收到测试通知后保存，并在监控项上启用。

```liquid title="自定义正文"
{"to":"mybot:private:123456","text":{{ msg | json }}}
```

```json title="附加请求头"
{"Authorization":"Bearer <HTTP API token>","Content-Type":"application/json"}
```
