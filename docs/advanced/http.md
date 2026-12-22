---
title: 网页与 HTTP 接口
description: 给插件加管理页面，使用页面套件，或者接收外部服务回调。
---

插件可以通过标准库 `net/http` 提供 WebUI 管理页面或外部 Webhook 回调，不需要自己监听端口。在构造插件或子插件时用 `p.HTTP(method, path).Handle(handler)` 登记路由；每条路由必须恰好调用一次 `Handle`，遗漏或重复时启动错误会指出方法和路径。

## 插件页面与页面套件

`PageTitle` 将路由注册为插件页面，自动显示在 WebUI 插件详情中。WebUI 装配扩展页 HTML 时会在业务脚本之前注入公共样式与 `window.AlonaBot` 桥接脚本；页面的静态资源须用 `Auth(web.AuthStatic)`（仅允许 GET / HEAD）注册，数据接口保持默认的管理员会话认证并通过 `AlonaBot.request` 调用。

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

	// 沙箱内加载静态资源不携带登录态，必须声明 web.AuthStatic。
	p.HTTP(http.MethodGet, "/assets/").Auth(web.AuthStatic).
		Handle(http.StripPrefix("/assets/", http.FileServerFS(webFS)))

	// 数据接口保持默认管理员会话认证，由页面通过 AlonaBot.request 调用。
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

### 页面套件参考

公共样式跟随明暗主题自动切换：

| 元素 | 类名 |
| --- | --- |
| 卡片 | `ab-card`、`ab-card-header`、`ab-card-body` |
| 按钮 | `ab-btn`、`ab-btn-primary`、`ab-btn-danger` |
| 输入框、下拉框 | `ab-input`、`ab-select` |
| 表格 | `ab-table` |
| 标签 | `ab-badge` |

`window.AlonaBot` 桥接 API：

| 方法 | 作用 |
| --- | --- |
| `AlonaBot.request(method, path, body?)` | 请求本插件接口，返回 `status`、`ok`、`data`、`headers`、`body`、`body_base64`、`text()`、`json()` |
| `AlonaBot.t(key, args?)` | 获取当前语言文本，见[多语言](i18n.md) |
| `AlonaBot.onTheme(fn)` | 订阅主题变更，注册时立即交付当前值并返回取消订阅函数 |
| `AlonaBot.onLocale(fn)` | 订阅语言变更，注册时立即交付当前值并返回取消订阅函数 |

- 不要直接用 `fetch` 请求受保护接口：沙箱内不带登录态；`AlonaBot.request` 仅在网络错误时拒绝 Promise，HTTP 错误从返回对象的 `status` / `ok` 读取。
- 页面顶部的插件名和全局搜索由 WebUI 提供；页面内按 ⌘K / Ctrl+K 会转交给 WebUI。相对路径按 `document.baseURI` 解析。

### 标题翻译

```json title="i18n/zh-CN.json"
{ "pages": { "/page": "待办" } }
```

## 访问地址、登录与管理员凭证

插件路由挂载在 `/plugins/<插件ID>/` 下（例如 `http://127.0.0.1:7650/plugins/alonabot-plugin-todo/page`），**默认仅允许已登录管理会话访问**。

私有路由内调用需要请求期管理员授权凭证的管理接口时，用 `web.AdminGrant(r)` 读取凭证（Handler 返回后凭证自动失效）：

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
		// 在当前请求生命周期内将 grant 传给需要管理员授权的管理调用。
		slog.Info("authorized admin action", "has_grant", true)
		w.WriteHeader(http.StatusNoContent)
	}))
}
```

## 接收外部回调

外部服务（如 GitHub Webhook）没有管理登录态，须通过 `Auth(...)` 声明公开回调模式并**自行校验请求来源**。在 `plugin_config_schema.json` 中声明必填密钥字段 `webhook_secret`：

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

| `web.Auth` 常量 | 声明的验证方式 |
| --- | --- |
| `web.AuthCallbackSignature` | 共享密钥对请求体签名 |
| `web.AuthCallbackState` | 路径或参数携带双方约定的随机 state |
| `web.AuthCallbackNonce` | 一次性随机 nonce |
| `web.AuthStatic` | 公开静态资源（仅 GET / HEAD） |

框架只记录回调鉴权声明，不代为验签。

## 安全与服务端模板渲染

- 插件页面运行在浏览器沙箱中，无法读取 WebUI 登录凭证；插件响应设置的 Cookie 会被移除。
- 服务端拼接用户输入生成 HTML 时，始终使用标准库 `html/template` 自动转义，不要用字符串拼接或 `text/template`：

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
