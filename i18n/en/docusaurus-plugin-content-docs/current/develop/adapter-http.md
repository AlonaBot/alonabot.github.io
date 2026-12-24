---
title: Callbacks, sign-in pages, testing, and publishing
description: Register platform webhooks, QR sign-in pages, write tests, live-debug, and publish an Adapter.
---

This page covers inbound platform HTTP webhooks, QR sign-in and authorization pages in WebUI, testing with `httptest` and `plugintest`, live debugging with CLI and `sdk/debug`, and publishing.

## Platform callbacks

Implement `adapter.HTTPRegistrar` on the Adapter value (embed `*adapter.Builder[*instance]` to reuse `adapter.New`). The SDK calls `RegisterHTTP` once per Wire Session and freezes the registrar when it returns:

```go
package component

import (
	"context"
	"crypto/subtle"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

type demoAdapter struct {
	*adapter.Builder[*instance]
	webhookSecret string
}

var _ adapter.HTTPRegistrar = (*demoAdapter)(nil)

func (a *demoAdapter) RegisterHTTP(routes web.Registrar) {
	routes.HTTP(http.MethodPost, "/webhook").
		Permission(request.Check(a.verifyWebhook)).
		Handle(http.HandlerFunc(a.handleWebhook))
}

func (a *demoAdapter) verifyWebhook(_ context.Context, r request.Head) (request.Decision, error) {
	token := r.Header.Get("X-Demo-Token")
	return request.Decision{
		Allowed: subtle.ConstantTimeCompare([]byte(token), []byte(a.webhookSecret)) == 1,
		Status:  http.StatusUnauthorized,
	}, nil
}

func (a *demoAdapter) handleWebhook(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusNoContent)
}
```

The public URL is `<base_url>/plugins/<component-ID>/webhook`.

| `Permission` condition | Permitted requests |
| --- | --- |
| Omitted or `request.OwnPage` | This Adapter's WebUI pages (default) |
| `request.WebUI` | Any signed-in management session |
| `request.Check(fn)` | `fn` checks headers, method, path, query, and remote address; rejected requests never reach the handler |
| `request.Anyone` | Everyone. Use it when the platform signature covers the body, and verify the signature in the handler |

`request.Check` can read the platform's `Authorization` header but not the body. An error ends the request with `500`. When running standalone with `adapter.NewBot` there is no management session, so `request.OwnPage` and `request.WebUI` never pass.

## QR sign-in and authorization pages

Build QR sign-in or authorization flows as an Adapter page. Declare it in `plugin.yaml` with the same rules as [plugin pages](../advanced/http.md#plugin-pages-and-page-kit):

```yaml title="plugin.yaml"
id: alonabot-adapter-demo
role: adapter
pages:
  dir: web
  items:
    - {id: login, title: Connect account}
```

Register the endpoints the page calls in `RegisterHTTP`. The default permission already limits them to this Adapter's pages:

```go
package component

import (
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/web"
)

func (a *demoAdapter) registerAccountRoutes(routes web.Registrar) {
	routes.HTTP(http.MethodPost, "/account/qr").Handle(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"task_id":   "random-login-task-id",
			"login_url": "https://platform.example/qr/random-login-task-id",
		})
	}))

	routes.HTTP(http.MethodGet, "/account/status").Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.URL.Query().Get("task_id")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"done":       true,
			"account_id": "bot-1001",
		})
	}))
}
```

The page creates a login task and polls it through `AlonaBot.request`, and shows the QR code with `AlonaBot.renderQRCode`:

```html title="web/index.html"
<!doctype html>
<html lang="en-US">
<head>
  <meta charset="utf-8">
</head>
<body>
  <div id="login-code"></div>
  <p id="status" role="status">Click to generate a login QR code.</p>
  <button class="ab-btn ab-btn-primary" id="start" type="button">Generate QR code</button>

  <script>
    const codeEl = document.getElementById("login-code");
    const statusEl = document.getElementById("status");
    const startBtn = document.getElementById("start");

    async function pollStatus(taskID) {
      const res = await AlonaBot.request("GET", `/account/status?task_id=${encodeURIComponent(taskID)}`);
      if (!res.ok) {
        statusEl.textContent = "Failed to check login status.";
        startBtn.disabled = false;
        return;
      }
      if (!res.data.done) {
        setTimeout(() => pollStatus(taskID), 2000);
        return;
      }
      codeEl.replaceChildren();
      statusEl.textContent = `Authorized. Enter account ID ${res.data.account_id} in the account form.`;
      startBtn.disabled = false;
    }

    startBtn.addEventListener("click", async () => {
      startBtn.disabled = true;
      const res = await AlonaBot.request("POST", "/account/qr");
      if (!res.ok) {
        statusEl.textContent = "Could not create login task.";
        startBtn.disabled = false;
        return;
      }
      AlonaBot.renderQRCode(codeEl, res.data.login_url, { size: 256 });
      statusEl.textContent = "Scan the QR code with the platform app...";
      setTimeout(() => pollStatus(res.data.task_id), 2000);
    });
  </script>
</body>
</html>
```

- Use random login task IDs and poll roughly every 2 seconds.
- Store the resulting credentials in Adapter storage keyed by account ID, and update them there when they refresh at runtime.
- Keep only the account identifier in the account configuration. A page cannot change the account form; the user fills it in and saves it in the WebUI account dialog.

## Testing

### Test an Adapter with httptest

Simulate the upstream platform API with `net/http/httptest` and drive a single instance with `adapter.NewBot` to cover sending, disconnects, and error responses:

```go title="adapter_test.go"
package component_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/errcode"
	"github.com/AlonaBot/AlonaBot/sdk/message"
)

func TestAdapterWithFakePlatform(t *testing.T) {
	var received string
	platform := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Text string `json:"text"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		received = body.Text
		w.WriteHeader(http.StatusOK)
	}))
	defer platform.Close()

	a := adapter.New(adapter.Namespace("demo"), func(ctx *adapter.Context) (*fakeInst, error) {
		var cfg struct {
			APIBase string `json:"api_base"`
		}
		if err := json.Unmarshal(ctx.ConfigJSON, &cfg); err != nil {
			return nil, err
		}
		return &fakeInst{id: ctx.InstanceID, apiBase: cfg.APIBase}, nil
	})

	bot, err := adapter.NewBot(a).
		Instance("one", map[string]any{"api_base": platform.URL}).
		DataDir(t.TempDir()).
		Start(t.Context())
	if err != nil {
		t.Fatalf("start bot: %v", err)
	}
	t.Cleanup(func() { _ = bot.Stop(context.Background()) })

	sid := message.SID("one", message.ChatPrivate, "alice", "")
	if _, err := bot.Send(t.Context(), sid, message.Text("hello")); err != nil {
		t.Fatalf("send: %v", err)
	}
	if received != "hello" {
		t.Fatalf("received = %q, want %q", received, "hello")
	}
}

type fakeInst struct {
	id, apiBase string
}

func (f *fakeInst) Account() adapter.Account { return adapter.Account{ID: f.id} }
func (*fakeInst) Stop(context.Context) error { return nil }
func (f *fakeInst) SendText(ctx context.Context, _ string, seg message.TextSegment) (*message.SendResult, *errcode.Error) {
	payload, _ := json.Marshal(map[string]string{"text": seg.Text})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, f.apiBase+"/send", bytes.NewReader(payload))
	if err != nil {
		return adapter.Rejected(), errcode.Internal.New(err.Error())
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return adapter.Rejected(), errcode.Unavailable.New(err.Error())
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return adapter.Rejected(), errcode.Unavailable.Errorf("status %d", resp.StatusCode)
	}
	return adapter.Accepted("m-1"), nil
}
```

### Test plugins with your platform declarations via plugintest

Use `plugintest.New(t).Plugin(p).Adapter("demo", ...).Start()` to test a plugin against your platform ID, permissions, events, and message declarations:

```go title="integration_test.go"
package component

import (
	"testing"

	"github.com/AlonaBot/AlonaBot/plugintest"
	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/component"
	"github.com/AlonaBot/AlonaBot/sdk/permission"
)

func TestPluginWithDemoAdapter(t *testing.T) {
	ownerPerm := permission.Platform("demo.group_owner").Implies(permission.ChatAdmin)

	p := sdk.NewPlugin(component.Metadata{ID: "demo-test", Name: "Demo Test", Version: "0.1.0"})
	p.Command("panel").Permission(ownerPerm.Permission()).Handle(func(c *sdk.CommandContext) error {
		return c.Reply("ok")
	})

	h := plugintest.New(t).
		Plugin(p).
		Adapter("demo", ownerPerm).
		Start()

	group := plugintest.Group("room-1")
	owner := plugintest.User{
		ID:          "alice",
		Permissions: []permission.Permission{ownerPerm.Permission()},
	}
	h.Text(group, owner, "/panel").RequireReply(t, "ok")
}
```

## Live debugging

Inspect operations and schemas on a running Core and invoke them from the CLI:

```sh
alonabot adapter instance list
alonabot adapter actions main
alonabot adapter call main demo.get_me --params '{}'
alonabot adapter call demo.inspect_chat --to main:private:alice --params '{"include_name":true}'
```

Go scripts can call the same management API via `sdk/debug.Client` (see [Test a running Core](../advanced/testing.md#test-a-running-core) for a full example including `Instances` and `Inject`):

```go
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"

	"github.com/AlonaBot/AlonaBot/sdk/debug"
)

func main() {
	ctx := context.Background()
	client := &debug.Client{
		URL:   "http://127.0.0.1:7650",
		Token: os.Getenv("ALONABOT_ADMIN_TOKEN"),
	}

	ops, err := client.Operations(ctx, "main", "demo.inspect_chat")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("operations:", len(ops))

	res, err := client.Invoke(ctx, debug.Call{
		Name:    "demo.inspect_chat",
		Version: 1,
		To:      "main:private:alice",
		Params:  json.RawMessage(`{"include_name":true}`),
	})
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("payload:", string(res.Payload))
}
```

## Publish

Follow [Packaging and publishing](../advanced/publish.md). Prefix public Adapter component IDs with `alonabot-adapter-`, and verify against [Plugin conventions](./rules.md) before releasing.
