---
title: 回调、登录页面、测试与发布
description: 注册平台 Webhook、扫码登录页面、编写测试、实时联调并发布 Adapter。
---

本页说明如何通过 HTTP 接收平台回调、在 WebUI 中提供扫码或授权页面、用 `httptest` 与 `plugintest` 测试，以及通过 CLI 和 `sdk/debug` 联调发布。

## 接收平台的回调

在 Adapter 值上实现 `adapter.HTTPRegistrar`（嵌入 `*adapter.Builder[*instance]` 即可复用 `adapter.New`）。SDK 在每次 Wire Session 启动时调用一次 `RegisterHTTP`，返回后冻结路由：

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

路由对外地址为 `<base_url>/plugins/<组件ID>/webhook`。

| `Permission` 条件 | 允许的请求 |
| --- | --- |
| 省略或 `request.OwnPage` | 本 Adapter 的 WebUI 页面（缺省） |
| `request.WebUI` | 任何已登录的管理会话 |
| `request.Check(fn)` | 由 `fn` 校验请求头、方法、路径、查询参数和远端地址，拒绝的请求不会进入 Handler |
| `request.Anyone` | 任何人。平台签名覆盖正文时用它公开路由，并在 Handler 中验签 |

`request.Check` 能读取平台发来的 `Authorization`，读不到请求正文。返回错误时请求以 `500` 结束。用 `adapter.NewBot` 独立运行时没有管理会话，`request.OwnPage` 和 `request.WebUI` 都不会通过。

## 扫码登录与授权页面

扫码登录或授权跳转做成 Adapter 的扩展页面。页面在 `plugin.yaml` 中声明，规则与[插件页面](../advanced/http.md#插件页面与页面套件)相同：

```yaml title="plugin.yaml"
id: alonabot-adapter-demo
role: adapter
pages:
  dir: web
  items:
    - {id: login, title: Connect account}
```

页面用到的接口在 `RegisterHTTP` 中登记，保持缺省权限即可只供本 Adapter 的页面调用：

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

页面通过 `AlonaBot.request` 创建登录任务并查询状态，用 `AlonaBot.renderQRCode` 显示二维码：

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

- 登录任务用随机 ID，轮询间隔约 2 秒。
- 登录得到的凭据按账号 ID 保存在 Adapter 自己的存储中，运行中刷新后直接更新存储。
- 账号配置只保留账号标识。页面不能改写账号表单，由用户在 WebUI 的账号对话框中填写并保存。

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
