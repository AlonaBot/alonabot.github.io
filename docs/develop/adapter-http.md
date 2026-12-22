---
title: 回调、账号页面、测试与发布
description: 注册平台 Webhook、WebUI 账号配置页、编写测试、实时联调并发布 Adapter。
---

本页说明如何通过 HTTP 接收平台回调、在 WebUI 中嵌入扫码或令牌配置页、用 `httptest` 与 `plugintest` 测试，以及通过 CLI 和 `sdk/debug` 联调发布。

## 接收平台的回调

在 Adapter 值上实现 `adapter.HTTPRegistrar`（嵌入 `*adapter.Builder[*instance]` 即可复用 `adapter.New`）。SDK 在每次 Wire Session 启动时调用一次 `RegisterHTTP`，返回后冻结路由：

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

路由对外地址为 `<base_url>/plugins/<组件ID>/webhook`。

| `Auth` 模式 | 说明 |
| --- | --- |
| 省略或 `web.AuthCoreSession` | 要求有效的 Core 管理会话（默认值） |
| `web.AuthPlatformToken` | 公开给平台回调，由 Adapter 自行校验平台令牌或签名 |
| `web.AuthStatic` | 公开的 `GET` / `HEAD` 静态资源 |

## 账号配置页面

扫码登录、授权跳转或 token 校验可做成 Adapter 自己的账号配置页，WebUI 在添加或编辑账号时打开。在同一个 `RegisterHTTP` 中登记页面与后端轮询路由：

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

WebUI 自动向沙箱页面注入公共样式与 `window.AlonaBot` 脚本（含 `getConfigContext`、`request`、`renderQRCode`、`completeConfig`）。完整的扫码登录页面示例：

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

| 规则 | 要求 |
| --- | --- |
| 路由约束 | 每个 Adapter 最多一个 `PageInstanceConfig` 页面；`PageTitle` 必填，`Auth` 保持零值（要求登录） |
| `getConfigContext()` | 返回 `mode`（`create` 或 `edit`）、`instance_id`、当前表单 `config`（密钥脱敏）和 `schema`。`create` 模式的 `instance_id` 仅为草稿名，不要拿它存数据，登录任务用随机 ID |
| `completeConfig({patch})` | 按 RFC 7396 合并进表单，仍由用户在对话框里保存；省略字段保留原值，`null` 删除字段。新增或替换密钥直接写明文，不要传 `$secret_set` 或 `$secret_ref`；每页只可提交一次 |
| 作用域保护 | 不在账号配置对话框内时，`getConfigContext` 与 `completeConfig` 均以 `FAILED_PRECONDITION` 拒绝 |
| 刷新凭据与轮询 | 运行中会刷新的凭据按账号 ID 存于 Adapter 自身存储，配置只保留账号标识；登录状态轮询间隔建议约 2 秒 |

## 测试

### 用 httptest 测试 Adapter

用 `net/http/httptest` 搭建本地模拟平台，通过 `adapter.NewBot` 启动单个账号测试发送、断线和错误响应：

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

### 用 plugintest 联测插件与平台声明

需要验证插件与平台权限、扩展事件或片段声明配合时，用 `plugintest.New(t).Plugin(p).Adapter("demo", ...).Start()`：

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

## 实时联调

运行中的 Core 可通过 CLI 查询实例操作与输入 Schema 并直接调用：

```sh
alonabot adapter instance list
alonabot adapter actions main
alonabot adapter call main demo.get_me --params '{}'
alonabot adapter call demo.inspect_chat --to main:private:alice --params '{"include_name":true}'
```

Go 调试脚本可使用 `sdk/debug.Client` 访问同一套管理接口（完整示例含 `Instances` 与 `Inject`，见[测试运行中的 Core](../advanced/testing.md#测试运行中的-core)）：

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

## 发布

打包与发布流程与插件一致，见[打包与发布](../advanced/publish.md)。公开发布的 Adapter 组件 ID 须以 `alonabot-adapter-` 开头，发布前对照[插件规范](./rules.md)运行检查。
