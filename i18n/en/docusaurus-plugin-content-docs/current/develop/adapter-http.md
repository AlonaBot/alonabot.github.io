---
title: Callbacks, account pages, testing, and publishing
description: Register platform webhooks, WebUI account configuration pages, write tests, live-debug, and publish an Adapter.
---

This page covers inbound platform HTTP webhooks, WebUI account setup pages, testing with `httptest` and `plugintest`, live debugging with CLI and `sdk/debug`, and publishing.

## Platform callbacks

Implement `adapter.HTTPRegistrar` on the Adapter value (embed `*adapter.Builder[*instance]` to reuse `adapter.New`). The SDK calls `RegisterHTTP` once per Wire Session and freezes the registrar when it returns:

```go
package component

import (
	"crypto/subtle"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/adapter"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

type demoAdapter struct {
	*adapter.Builder[*instance]
	webhookSecret string
}

var _ adapter.HTTPRegistrar = (*demoAdapter)(nil)

func (a *demoAdapter) RegisterHTTP(routes web.Registrar) {
	routes.HTTP(http.MethodPost, "/webhook").
		Auth(web.AuthPlatformToken).
		Handle(http.HandlerFunc(a.handleWebhook))
}

func (a *demoAdapter) handleWebhook(w http.ResponseWriter, r *http.Request) {
	token := r.Header.Get("X-Demo-Token")
	if subtle.ConstantTimeCompare([]byte(token), []byte(a.webhookSecret)) != 1 {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
```

The public URL is `<base_url>/plugins/<component-ID>/webhook`.

| `Auth` mode | Behavior |
| --- | --- |
| Omitted or `web.AuthCoreSession` | Requires a valid Core management session (default) |
| `web.AuthPlatformToken` | Public platform callback; Adapter validates the platform token or signature |
| `web.AuthStatic` | Public `GET` / `HEAD` static assets |

## Account configuration pages

Provide QR sign-in, OAuth flows, or token checks in an Adapter account page that WebUI opens when creating or editing an instance. Register the page and polling endpoints in the same `RegisterHTTP` method:

```go
package component

import (
	_ "embed"
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk/web"
)

//go:embed account.html
var accountPageHTML []byte

func (a *demoAdapter) registerAccountRoutes(routes web.Registrar) {
	routes.HTTP(http.MethodGet, "/account/").
		PageTitle("Connect account").
		PagePurpose(web.PageInstanceConfig).
		Handle(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(accountPageHTML)
		}))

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
			"done":  true,
			"patch": map[string]any{"account_id": "bot-1001", "name": "Demo Bot"},
		})
	}))
}
```

WebUI automatically injects shared styles and `window.AlonaBot` (`getConfigContext`, `request`, `renderQRCode`, `completeConfig`) into the sandboxed page. Complete QR login example:

```html title="account.html"
<!doctype html>
<html lang="en-US">
<head>
  <meta charset="utf-8">
  <title>Connect account</title>
</head>
<body>
  <p id="mode"></p>
  <div id="login-code"></div>
  <p id="status" role="status">Starting login...</p>
  <button id="start" type="button">Generate QR code</button>

  <script>
    const modeEl = document.getElementById("mode");
    const codeEl = document.getElementById("login-code");
    const statusEl = document.getElementById("status");
    const startBtn = document.getElementById("start");
    let pollTimer;

    async function init() {
      try {
        const ctx = await AlonaBot.getConfigContext();
        modeEl.textContent = ctx.mode === "edit"
          ? `Editing instance: ${ctx.instance_id}`
          : "Creating a new account";
        statusEl.textContent = "Click to generate a login QR code.";
      } catch (err) {
        statusEl.textContent = `Context unavailable (${err.code || "ERROR"}): ${err.message}`;
        startBtn.disabled = true;
      }
    }

    async function pollStatus(taskID) {
      const res = await AlonaBot.request("GET", `/account/status?task_id=${encodeURIComponent(taskID)}`);
      if (!res.ok) {
        statusEl.textContent = "Failed to check login status.";
        return;
      }
      if (!res.data?.done) {
        pollTimer = setTimeout(() => pollStatus(taskID), 2000);
        return;
      }
      statusEl.textContent = "Authorized, applying configuration...";
      await AlonaBot.completeConfig({ patch: res.data.patch });
      statusEl.textContent = "Applied to form. Click Save in the dialog.";
    }

    startBtn.addEventListener("click", async () => {
      clearTimeout(pollTimer);
      startBtn.disabled = true;
      try {
        const res = await AlonaBot.request("POST", "/account/qr");
        if (!res.ok) {
          statusEl.textContent = "Could not create login task.";
          startBtn.disabled = false;
          return;
        }
        AlonaBot.renderQRCode(codeEl, res.data.login_url, { size: 256 });
        statusEl.textContent = "Scan the QR code with the platform app...";
        pollTimer = setTimeout(() => pollStatus(res.data.task_id), 2000);
      } catch (err) {
        statusEl.textContent = err.message;
        startBtn.disabled = false;
      }
    });

    init();
  </script>
</body>
</html>
```

| Rule | Requirement |
| --- | --- |
| Route limits | At most one `PageInstanceConfig` page per Adapter; `PageTitle` is required and `Auth` stays zero (login required) |
| `getConfigContext()` | Returns `mode` (`create` or `edit`), `instance_id`, current `config` (secrets masked), and `schema`. In `create` mode `instance_id` is only a draft name—never persist data under it; use a random login task ID |
| `completeConfig({patch})` | Merges per RFC 7396 into the dialog form for the user to save; omitted fields stay unchanged and `null` deletes a field. Pass plaintext for new or replaced secrets (never `$secret_set` or `$secret_ref`); callable once per page |
| Dialog scope | Outside the account configuration dialog, both calls reject with `FAILED_PRECONDITION` |
| Refreshable credentials | Store credentials that refresh at runtime in Adapter storage keyed by account ID, keeping only the account identifier in config; poll login status roughly every 2 seconds |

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
