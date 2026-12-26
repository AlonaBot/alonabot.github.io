---
title: Pages and HTTP endpoints
description: Add plugin management pages with the Page Kit and receive external webhook callbacks.
---

Declare management pages in `plugin.yaml` and Core serves their static files. Write the data endpoints and external webhooks with Go's standard `net/http`; Core owns the HTTP listener. Register routes with `p.HTTP(method, path).Handle(handler)` while constructing a plugin or subplugin; call `Handle` exactly once per route.

## Plugin pages and Page Kit

Every page appears in the WebUI side navigation and in the component details. Building one takes three steps: declare it in `plugin.yaml`, register data endpoints in Go, and call them from the page. Plugins, Adapters, and Agents use the same declaration.

Pages and endpoints need no one-to-one mapping. `AlonaBot.request("GET", "/items")` always calls `/items` of the component that owns the page, and any page of that component can call it.

```text
alonabot-plugin-todo/
├── plugin.yaml
├── plugin.go
├── i18n/
└── web/
    ├── index.html
    ├── history.html
    └── assets/
        └── todo.svg
```

### 1. Declare the pages

```yaml title="plugin.yaml"
id: alonabot-plugin-todo
name: To-do List
version: 0.1.0
source: github.com/yourname/alonabot-plugin-todo
role: plugin
pages:
  dir: web
  items:
    - {id: home, title: To-do, icon: assets/todo.svg}
    - {id: history, title: History, entry: history.html}
```

| Field | Meaning |
| --- | --- |
| `dir` | Page directory relative to the project root. **The whole directory is packaged**, so keep only static files that pages may read |
| `items[].id` | Page identifier, unique within the component; starts with a lowercase letter and may contain lowercase letters, digits, `_`, and `-`. Keep it stable after publishing because bookmarked addresses contain it |
| `items[].title` | English title; for other languages see [Translate page titles](#translate-page-titles) |
| `items[].entry` | Page file; defaults to `index.html` |
| `items[].icon` | Optional icon file. Only its shape is used and the color follows the interface text, so prefer a single-color SVG with a transparent background |

`entry` and `icon` are relative to `dir`, use `/` separators, and cannot be absolute, contain `..`, or point to symlinks. `alonabot check` reports missing files. For all other fields see the [plugin.yaml reference](../reference/plugin-manifest.md).

With a frontend framework, point `dir` at the build output (for example `frontend/dist`), build before packaging, and reference scripts and styles by relative path.

Pages still open while the component hibernates; it wakes when a page calls one of its endpoints. Disabling the component removes its pages from the navigation.

### 2. Register data endpoints

Register them with `p.HTTP`, without the plugin ID in the path. Adapters register in `RegisterHTTP`; see [Adapter HTTP endpoints](../develop/adapter-http.md).

```go title="plugin.go"
package plugin

import (
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	// By default only this plugin's own pages can call it, through AlonaBot.request.
	p.HTTP(http.MethodGet, "/items").Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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

### 3. Call them from the page

WebUI injects shared styles and `window.AlonaBot` before your scripts, so there is nothing to import:

```html title="web/index.html"
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
</head>
<body>
  <div class="ab-card">
    <div class="ab-card-header" id="title">To-do</div>
    <div class="ab-card-body">
      <div style="display: grid; grid-template-columns: 1fr auto; gap: 8px; margin-bottom: 12px">
        <input class="ab-input" id="filter" placeholder="Filter...">
        <button class="ab-btn ab-btn-primary" id="refresh">Refresh</button>
      </div>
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
      document.getElementById("title").textContent = await AlonaBot.t("page.title");
      document.getElementById("refresh").textContent = await AlonaBot.t("page.refresh");
    }

    async function load() {
      const res = await AlonaBot.request("GET", "/items");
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
        badge.className = item.status === "done" ? "ab-badge ab-badge-success" : "ab-badge";
        badge.textContent = item.status;
        tdStatus.appendChild(badge);
        tr.append(tdTitle, tdStatus);
        tbody.appendChild(tr);
      }
    }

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

Write `web/history.html` the same way. Run `alonabot run` and sign in to WebUI; both pages appear in the side navigation.

### Page Kit reference

Theme-aware CSS classes supplied by WebUI:

| Element | Classes |
| --- | --- |
| Card | `ab-card`, `ab-card-header`, `ab-card-body`, `ab-card-footer` |
| Button | `ab-btn`, `ab-btn-primary`, `ab-btn-soft`, `ab-btn-danger` |
| Input, select | `ab-input`, `ab-select` |
| Table | `ab-table` |
| Status badge | `ab-badge`, plus `ab-badge-success`, `ab-badge-warning`, `ab-badge-danger`, or `ab-badge-critical` |
| Field label | `ab-label` |

Plain `<button>`, `<input>`, `<textarea>`, `<select>`, `<table>`, and `<label>` elements get the same styles without a class.

Use pixel font sizes as usual. When a user changes the font size in WebUI, WebUI scales the whole page, so you do not need to adapt it.

Use these CSS variables in your own styles; they switch with the theme:

| Purpose | Variables |
| --- | --- |
| Background | `--ab-bg` (page), `--ab-surface` (card), `--ab-surface-2` (hover, table header) |
| Text and borders | `--ab-text`, `--ab-text-muted`, `--ab-line` |
| Accent | `--ab-accent`, `--ab-accent-soft` |
| Status | `--ab-success`, `--ab-warning`, `--ab-danger`, `--ab-critical` |
| Radius | `--ab-radius-sm`, `--ab-radius`, `--ab-radius-lg` |
| Fonts | `--ab-font-sans`, `--ab-font-mono` |

```css
.note { color: var(--ab-text-muted); border-left: 3px solid var(--ab-accent); }
```

Elements available to every page:

| Element | Purpose |
| --- | --- |
| `<ab-select>` | Select box; nest `<option>` or assign `[{label, value}]` to `options` |
| `<ab-markdown>` | Renders the Markdown assigned to `value` |
| `<ab-markdown-editor>` | Edits and previews Markdown; read and write `value` |

`window.AlonaBot` bridge methods:

| Method | Purpose |
| --- | --- |
| `AlonaBot.request(method, path, body?)` | Calls plugin endpoints; returns `status`, `ok`, `headers`, `body` (response text), and `data` (parsed JSON) |
| `AlonaBot.t(key, args?)` | Looks up text from `messages` in the language files; see [Internationalization](i18n.md) |
| `AlonaBot.onTheme(fn)` | Subscribes to theme changes; `fn(theme, tokens)` receives `light` or `dark` and the current CSS variable values. Fires immediately and returns an unsubscribe function. Shared styles switch on their own, so use this only when a script needs colors, such as for a canvas or chart |
| `AlonaBot.onLocale(fn)` | Subscribes to locale changes; fires immediately and returns an unsubscribe function |
| `AlonaBot.renderQRCode(element, text, {size})` | Draws a QR code inside the element |

- Do not call protected endpoints with raw `fetch`: sandboxed pages carry no cookies. `AlonaBot.request` rejects only on network errors; inspect `status` / `ok` for HTTP errors.
- Endpoint paths must not start with `/api`, `/plugins`, `/auth`, `/admin`, `/media`, `/healthz`, or `/internal`; `AlonaBot.request` rejects them.
- WebUI renders the page header and global search (⌘K / Ctrl+K forwards to WebUI). Resolve relative asset paths against `document.baseURI`.

### Translate page titles

Titles are translated by page `id`. Put text used inside the page under `messages`, with the English source in `i18n/en-US.json`:

```json title="i18n/zh-CN.json"
{
  "pages": { "home": "待办", "history": "历史" },
  "messages": { "page.title": "待办", "page.refresh": "刷新" }
}
```

## URLs, authentication, and admin grants

Plugin routes are served under `/plugins/<plugin-ID>/` (for example `http://127.0.0.1:7650/plugins/alonabot-plugin-todo/items`) and **accept only requests from the plugin's own pages by default**. Use `.Permission(...)` with a condition from `sdk/permission/request` to change this:

| Condition | Permitted requests |
| --- | --- |
| `request.OwnPage` | The plugin's own pages (default) |
| `request.WebUI` | Any signed-in management session, including pages of other plugins |
| `request.Anyone` | Everyone; for callbacks that verify their own origin |
| `request.Check(fn)` | Decided by `fn` from headers, method, path, query, and remote address; the body is not available |

Combine conditions with `And` and `Or`. Requests without a session get `401`; signed-in requests from elsewhere get `403`.

When a request admitted by a management session needs the per-request admin grant for a management call, read it with `web.AdminGrant(r)` (the grant expires as soon as the handler returns):

```go
package plugin

import (
	"log/slog"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/web"
)

func registerAdminAction(p *sdk.Plugin) {
	p.HTTP(http.MethodPost, "/sync").Handle(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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

External services such as GitHub webhooks lack a management session. Make the route public with `request.Anyone` and **verify the request origin in the handler**. Declare a required secret field `webhook_secret` in `plugin_config_schema.json`:

```go
package plugin

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
	"github.com/AlonaBot/AlonaBot/sdk/send"
)

func registerWebhook(p *sdk.Plugin) {
	p.HTTP(http.MethodPost, "/webhook").Permission(request.Anyone).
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
			if err := send.Text(r.Context(), session, "New push to main."); err != nil {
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

When the signature covers the request body, verify it in the handler as above. When a header token is enough, use `request.Check` so rejected requests never reach the handler:

```go
package plugin

import (
	"context"
	"crypto/subtle"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/permission/request"
)

func registerDeployHook(p *sdk.Plugin, deployed http.Handler) {
	verify := func(_ context.Context, r request.Head) (request.Decision, error) {
		secret := p.Config().String("deploy_token")
		got := r.Header.Get("X-Deploy-Token")
		return request.Decision{
			Allowed: secret != "" && subtle.ConstantTimeCompare([]byte(got), []byte(secret)) == 1,
			Status:  http.StatusUnauthorized,
		}, nil
	}
	p.HTTP(http.MethodPost, "/deployed").Permission(request.Check(verify)).Handle(deployed)
}
```

`Status` is the rejection status and defaults to `403`. An error from the callback ends the request with `500`.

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
