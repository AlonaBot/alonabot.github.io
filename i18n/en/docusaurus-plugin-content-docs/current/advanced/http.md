---
title: Pages and HTTP endpoints
description: Add plugin management pages with the Page Kit and receive external webhook callbacks.
---

Plugins expose WebUI management pages and external webhooks using Go's standard `net/http`—Core owns the HTTP listener. Register routes with `p.HTTP(method, path).Handle(handler)` while constructing a plugin or subplugin; call `Handle` exactly once per route.

## Plugin pages and Page Kit

`PageTitle` registers a route as a plugin page inside WebUI. WebUI assembles the HTML and injects shared theme styles plus `window.AlonaBot` before your scripts. Register page static assets with `Auth(web.AuthStatic)` (GET / HEAD only), keep data routes behind the default admin session auth, and fetch data via `AlonaBot.request`.

```go title="plugin.go"
package plugin

import (
	"embed"
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

//go:embed web/index.html web/assets/*
var webFS embed.FS

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	p.HTTP(http.MethodGet, "/page").PageTitle("To-do").
		Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			data, err := webFS.ReadFile("web/index.html")
			if err != nil {
				http.Error(w, "page missing", http.StatusInternalServerError)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write(data)
		}))

	// Sandboxed pages load static assets without credentials, so mark them AuthStatic.
	p.HTTP(http.MethodGet, "/assets/").Auth(web.AuthStatic).
		Handle(http.StripPrefix("/assets/", http.FileServerFS(webFS)))

	// Data endpoints keep default admin session auth and are called via AlonaBot.request.
	p.HTTP(http.MethodGet, "/api/items").Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": []map[string]string{
				{"title": "Buy milk", "status": "open"},
				{"title": "Call mom", "status": "done"},
			},
		})
	}))

	return p
}
```

```html title="web/index.html"
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="assets/page.css">
</head>
<body>
  <div class="ab-card">
    <div class="ab-card-header" id="title">To-do</div>
    <div class="ab-card-body">
      <input class="ab-input" id="filter" placeholder="Filter...">
      <button class="ab-btn ab-btn-primary" id="refresh">Refresh</button>
      <table class="ab-table">
        <thead>
          <tr><th id="col-title">Title</th><th id="col-status">Status</th></tr>
        </thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>
  <script>
    async function renderText() {
      document.getElementById("title").textContent = await AlonaBot.t("pages./page");
      document.getElementById("refresh").textContent = await AlonaBot.t("ui.refresh");
    }

    async function load() {
      const res = await AlonaBot.request("GET", "/api/items");
      if (!res.ok) return;
      const keyword = document.getElementById("filter").value.toLowerCase();
      const tbody = document.getElementById("rows");
      tbody.replaceChildren();
      for (const item of res.data.items) {
        if (keyword && !item.title.toLowerCase().includes(keyword)) continue;
        const tr = document.createElement("tr");
        const tdTitle = document.createElement("td");
        tdTitle.textContent = item.title;
        const tdStatus = document.createElement("td");
        const badge = document.createElement("span");
        badge.className = "ab-badge";
        badge.textContent = item.status;
        tdStatus.appendChild(badge);
        tr.append(tdTitle, tdStatus);
        tbody.appendChild(tr);
      }
    }

    AlonaBot.onTheme((theme) => {
      document.documentElement.dataset.theme = theme;
    });
    AlonaBot.onLocale(() => {
      renderText();
    });
    document.getElementById("refresh").onclick = load;
    document.getElementById("filter").oninput = load;
    load();
  </script>
</body>
</html>
```

### Page Kit reference

Theme-aware CSS classes supplied by WebUI:

| Element | Classes |
| --- | --- |
| Card | `ab-card`, `ab-card-header`, `ab-card-body` |
| Button | `ab-btn`, `ab-btn-primary`, `ab-btn-danger` |
| Input, select | `ab-input`, `ab-select` |
| Table | `ab-table` |
| Badge | `ab-badge` |

`window.AlonaBot` bridge methods:

| Method | Purpose |
| --- | --- |
| `AlonaBot.request(method, path, body?)` | Calls plugin endpoints; returns `status`, `ok`, `data`, `headers`, `body`, `body_base64`, `text()`, `json()` |
| `AlonaBot.t(key, args?)` | Looks up localized text; see [Internationalization](i18n.md) |
| `AlonaBot.onTheme(fn)` | Subscribes to theme changes; fires immediately and returns an unsubscribe function |
| `AlonaBot.onLocale(fn)` | Subscribes to locale changes; fires immediately and returns an unsubscribe function |

- Do not call protected endpoints with raw `fetch`: sandboxed pages carry no cookies. `AlonaBot.request` rejects only on network errors; inspect `status` / `ok` for HTTP errors.
- WebUI renders the page header and global search (⌘K / Ctrl+K forwards to WebUI). Resolve relative asset paths against `document.baseURI`.

### Translate page titles

```json title="i18n/zh-CN.json"
{ "pages": { "/page": "待办" } }
```

## URLs, authentication, and admin grants

Plugin routes are served under `/plugins/<plugin-ID>/` (for example `http://127.0.0.1:7650/plugins/alonabot-plugin-todo/page`) and **require an authenticated management session by default**.

When a private route needs the per-request admin grant for a management call, read it with `web.AdminGrant(r)` (the grant expires as soon as the handler returns):

```go
package plugin

import (
	"log/slog"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

func registerAdminAction(p *sdk.Plugin) {
	p.HTTP(http.MethodPost, "/api/sync").Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		grant := web.AdminGrant(r)
		if grant == "" {
			http.Error(w, "missing admin grant", http.StatusForbidden)
			return
		}
		// Pass grant to management calls within this request lifetime.
		slog.Info("authorized admin action", "has_grant", true)
		w.WriteHeader(http.StatusNoContent)
	}))
}
```

## External callbacks

External services such as GitHub webhooks lack a management session. Declare a public callback mode with `Auth(...)` and **verify the request origin yourself**. Declare a required secret field `webhook_secret` in `plugin_config_schema.json`:

```go
package plugin

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/send"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

func registerWebhook(p *sdk.Plugin) {
	p.HTTP(http.MethodPost, "/webhook").Auth(web.AuthCallbackSignature).
		Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, err := io.ReadAll(r.Body)
			if err != nil {
				http.Error(w, "bad request", http.StatusBadRequest)
				return
			}
			if !validSignature(r.Header.Get("X-Hub-Signature-256"), body, p.Config().String("webhook_secret")) {
				http.Error(w, "invalid signature", http.StatusUnauthorized)
				return
			}
			session := p.Config().String("notify_session")
			if err := send.SendText(r.Context(), session, "New push to main."); err != nil {
				http.Error(w, "delivery failed", http.StatusBadGateway)
				return
			}
			w.WriteHeader(http.StatusNoContent)
		}))
}

func validSignature(header string, body []byte, secret string) bool {
	if secret == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	want := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(header), []byte(want))
}
```

| `web.Auth` constant | Declared verification |
| --- | --- |
| `web.AuthCallbackSignature` | Shared-secret request signature |
| `web.AuthCallbackState` | Shared random state token in URL |
| `web.AuthCallbackNonce` | One-time random nonce |
| `web.AuthStatic` | Public static asset (GET / HEAD only) |

Core records the declaration but does not verify callback signatures for you.

## Security and safe HTML rendering

- Plugin pages run in a browser sandbox isolated from WebUI credentials; cookies set by plugins are stripped.
- Always render server-side HTML with `html/template` so untrusted values are escaped automatically:

```go
package plugin

import (
	"html/template"
	"net/http"
)

var summaryTmpl = template.Must(template.New("summary").Parse(
	`<!doctype html><html><body><div class="ab-card"><div class="ab-card-body">{{.Title}}</div></div></body></html>`,
))

func serveSummary(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = summaryTmpl.Execute(w, struct{ Title string }{
		Title: r.URL.Query().Get("title"),
	})
}
```
