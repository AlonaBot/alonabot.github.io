---
title: Run an adapter on its own
description: Receive and send messages on one platform account, or deliver alerts over HTTP.
---

import Tabs from "@theme/Tabs";
import TabItem from "@theme/TabItem";

Use `sdk/adapter` to start one account for receiving and sending messages. For commands, permissions, or plugins, [embed Core](embedded.md#embed-core-in-a-go-application). Use the Go version required by the adapter's `go.mod`. Start each bot account on only one node.

## Use an adapter in a Go app

This example uses the protocol 3 Telegram Adapter (`v0.6.0`). Pass account settings such as `map[string]any{"token": token}`. This example stores data in `./bot-data`. If you omit `DataDir`, the bot stores its receive cursor and adapter files in a temporary directory that it removes on shutdown.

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

- `Send` uses a session SID such as `mybot:private:123456`. You can reuse `event.Session` from a received event. Keep any receipt returned with an error so you can identify what was delivered. For media, use adapter-supported HTTPS URLs or inline base64. Use link buttons.
- Register `OnEvent` to receive events. With `Start`, events are discarded if you omit it.
- Call `bot.Stop(stopCtx)` to shut down, or cancel the startup context and call `bot.Wait()`. `Wait` reports permanent receive failures. If the stop context expires, you can still call `Wait` for the cleanup result.
- For QQ webhooks and OneBot 11 reverse WebSockets, mount `Handler` on the host HTTP server. The `/bot/` mount below puts the QQ callback at `/bot/webhook/mybot` and the OneBot 11 endpoint at `/bot/ws/mybot`. Callbacks use platform authentication.

```go
mux.Handle("/bot/", http.StripPrefix("/bot", bot.Handler(apiToken)))
```

## Run from the command line

Create `bot.json` in the official adapter's source directory. This example uses Telegram. Put platform credentials in `config` and a separate, nonempty HTTP API credential in the outer `token` field. In your own entry point, you can instead supply both the address and a nonempty HTTP token with `Listen(addr, token)`. Keep `bot.json` out of version control because it contains credentials.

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

For QQ and OneBot 11, use the account settings and entry point for [QQ](https://github.com/AlonaBot/alonabot-adapter-qq/blob/main/docs/development.md#run-standalone) or [OneBot 11](https://github.com/AlonaBot/alonabot-adapter-onebot11/blob/main/docs/development.md#run-the-adapter-directly).

These commands call `adapter.NewBot(telegram.New()).Run()` or the corresponding platform constructor. `Run` reads `bot.json` in the working directory, listens at `127.0.0.1:8090` by default, saves state in `data/`, and prints incoming events to stdout. Press Ctrl-C to stop.

To supply account and listener settings in Go, import `os`, call this function from `main`, and handle its error. With `Instance` set in code, `Run` uses the code configuration.

```go
func runAdapter() error {
	return adapter.NewBot(telegram.New()).
		Instance("mybot", map[string]any{"token": os.Getenv("TELEGRAM_BOT_TOKEN")}).
		Listen("127.0.0.1:8090", os.Getenv("BOT_API_TOKEN")).
		Run()
}
```

Call `Listen(addr, token)` once with two nonempty values. It overrides the address and HTTP token in `bot.json`. If the account is configured in code, `Run` opens HTTP only with `Listen`. QQ webhooks and OneBot 11 reverse WebSockets need that listener. To use the host's HTTP server, call `Start` directly and mount `Handler`. `Start` returns an error if the builder has a `Listen` setting.

## HTTP API

The `Run` listener and `bot.Handler(apiToken)` serve the following endpoints. Include `Authorization: Bearer <HTTP API token>`. An empty token passed to `Handler` disables all three endpoints.

| Endpoint | Request and result |
| --- | --- |
| `POST /send` | JSON with `to` (session SID) and `text`. Returns a receipt as `result` and an `error` on failure. |
| `GET /operations` | Lists operation names, versions, scopes, and parameter and result schemas. |
| `POST /call` | JSON with `name`, `version`, `params`, and either `instance` for account operations or `to` for chat operations. Read `payload` and `error` from the response. Platform errors can accompany HTTP 200. |

Set `BOT_API_TOKEN` to the listener's HTTP token and replace the SID with a chat your bot can reach.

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

## Connect Uptime Kuma

If Kuma shares the bot's loopback network, use `http://127.0.0.1:8090/send` directly. For Kuma in a bridged container, keep the bot on loopback and run a reverse proxy on the bot host. Bind the proxy to a host address reachable from the container, forward `POST /send` to `http://127.0.0.1:8090/send`, and preserve the `Authorization` header. Use HTTPS to reach the proxy across machines.

1. Add a **Webhook** notification in Uptime Kuma and select **POST**. Set the **Post URL** to the direct address or the proxy address reachable from the container, ending in `/send`.
2. Select a custom request body and paste the template below. Replace `to` with the destination SID. The `json` filter quotes and escapes the alert text.
3. Enable **Additional Headers** and paste the JSON below with your HTTP token. Click **Test**. Once the test notification arrives in the chat, save the notification and enable it on the monitor.

```liquid title="Custom body"
{"to":"mybot:private:123456","text":{{ msg | json }}}
```

```json title="Additional headers"
{"Authorization":"Bearer <HTTP API token>","Content-Type":"application/json"}
```
