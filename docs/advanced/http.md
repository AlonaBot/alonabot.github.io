---
title: 网页与 HTTP 接口
description: 给插件加管理页面，使用页面套件，或者接收外部服务回调。
---

插件的管理页面在 `plugin.yaml` 中声明，由 Core 直接提供静态文件；页面用到的数据接口和外部 Webhook 回调用标准库 `net/http` 编写，不需要自己监听端口。在构造插件或子插件时用 `p.HTTP(method, path).Handle(handler)` 登记路由；每条路由必须恰好调用一次 `Handle`，遗漏或重复时启动错误会指出方法和路径。

## 插件页面与页面套件

把页面的 HTML、脚本、样式和图标放进一个独立目录，在 `plugin.yaml` 的 `pages` 中声明，页面会显示在 WebUI 插件详情中。插件、Adapter 和 Agent 的写法相同：

```yaml title="plugin.yaml"
id: alonabot-plugin-todo
role: plugin
pages:
  dir: web
  items:
    - {id: home, title: To-do, icon: assets/todo.svg}
    - {id: history, title: History, entry: history.html}
```

| 字段 | 说明 |
| --- | --- |
| `dir` | 页面目录，相对工程根。**整个目录都会打包**，只放可供页面读取的静态文件 |
| `items[].id` | 页面标识，组件内唯一，以小写字母开头，可含小写字母、数字、`_` 和 `-` |
| `items[].title` | 英文标题 |
| `items[].entry` | 页面文件，缺省 `index.html` |
| `items[].icon` | 图标文件，可省略 |

`entry` 和 `icon` 相对 `dir`，用 `/` 分隔，不能用绝对路径、`..` 或符号链接。插件休眠时页面仍能打开，页面请求数据接口时才会唤醒插件。

WebUI 会在页面脚本之前注入公共样式与 `window.AlonaBot` 桥接脚本。数据接口用 `p.HTTP` 登记，页面通过 `AlonaBot.request` 调用：

```go title="plugin.go"
package plugin

import (
	"encoding/json"
	"net/http"

	"github.com/AlonaBot/AlonaBot/sdk"
)

func New() *sdk.Plugin {
	p := sdk.NewPlugin()

	// 默认只接受本插件页面通过 AlonaBot.request 发出的请求。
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
| 卡片 | `ab-card`、`ab-card-header`、`ab-card-body`、`ab-card-footer` |
| 按钮 | `ab-btn`、`ab-btn-primary`、`ab-btn-soft`、`ab-btn-danger` |
| 输入框、下拉框 | `ab-input`、`ab-select` |
| 表格 | `ab-table` |
| 标签 | `ab-badge` |

页面可直接使用这些元素：

| 元素 | 作用 |
| --- | --- |
| `<ab-select>` | 下拉框，内含 `<option>`，或给 `options` 赋值 `[{label, value}]` |
| `<ab-markdown>` | 显示 Markdown，给 `value` 赋值 |
| `<ab-markdown-editor>` | 编辑并预览 Markdown，用 `value` 读写 |

`window.AlonaBot` 桥接 API：

| 方法 | 作用 |
| --- | --- |
| `AlonaBot.request(method, path, body?)` | 请求本插件接口，返回 `status`、`ok`、`headers`、`body`（响应文本）和 `data`（解析后的 JSON） |
| `AlonaBot.t(key, args?)` | 按键取语言文件 `messages` 中的当前语言文本，见[多语言](i18n.md) |
| `AlonaBot.onTheme(fn)` | 订阅主题变更，注册时立即交付当前值并返回取消订阅函数 |
| `AlonaBot.onLocale(fn)` | 订阅语言变更，注册时立即交付当前值并返回取消订阅函数 |
| `AlonaBot.renderQRCode(element, text, {size})` | 在元素中绘制二维码 |

- 不要直接用 `fetch` 请求受保护接口：沙箱内不带登录态；`AlonaBot.request` 仅在网络错误时拒绝 Promise，HTTP 错误从返回对象的 `status` / `ok` 读取。
- 接口路径不要以 `/api`、`/plugins`、`/auth`、`/admin`、`/media`、`/healthz` 或 `/internal` 开头，`AlonaBot.request` 会拒绝这些路径。
- 页面顶部的插件名和全局搜索由 WebUI 提供；页面内按 ⌘K / Ctrl+K 会转交给 WebUI。相对路径按 `document.baseURI` 解析。

### 标题翻译

标题按页面 `id` 翻译。页面内的文字放在 `messages`，英文写在 `i18n/en-US.json`：

```json title="i18n/zh-CN.json"
{
  "pages": { "home": "待办", "history": "历史" },
  "messages": { "page.title": "待办", "page.refresh": "刷新" }
}
```

## 访问地址、登录与管理员凭证

插件路由挂载在 `/plugins/<插件ID>/` 下（例如 `http://127.0.0.1:7650/plugins/alonabot-plugin-todo/items`），**默认只接受本插件页面发出的请求**。需要放宽时用 `.Permission(...)` 声明 `sdk/permission/request` 的条件：

| 条件 | 允许的请求 |
| --- | --- |
| `request.OwnPage` | 本插件的页面（缺省） |
| `request.WebUI` | 任何已登录的管理会话，包括其他插件的页面 |
| `request.Anyone` | 任何人，用于自行验证来源的回调 |
| `request.Check(fn)` | 由 `fn` 根据请求头、方法、路径、查询参数和远端地址判断，读不到正文 |

条件可用 `And`、`Or` 组合。未登录返回 `401`，已登录但不是本插件页面返回 `403`。

凭管理登录通过的请求中，如需调用要求管理员授权的管理接口，用 `web.AdminGrant(r)` 读取凭证（Handler 返回后凭证自动失效）：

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
		// 在当前请求生命周期内将 grant 传给需要管理员授权的管理调用。
		slog.Info("authorized admin action", "has_grant", true)
		w.WriteHeader(http.StatusNoContent)
	}))
}
```

## 接收外部回调

外部服务（如 GitHub Webhook）没有管理登录态，用 `request.Anyone` 公开路由，并**在 Handler 中自行校验请求来源**。在 `plugin_config_schema.json` 中声明必填密钥字段 `webhook_secret`：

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

签名覆盖请求正文时，像上面这样在 Handler 中验证。只需检查请求头中的令牌时用 `request.Check`，验证失败的请求不会进入 Handler：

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

`Status` 是拒绝时的状态码，省略时为 `403`。回调返回错误时请求以 `500` 结束。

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
