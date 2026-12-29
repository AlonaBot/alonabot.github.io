---
title: WebUI
description: Manage the bot in your browser.
---

WebUI provides browser-based management. Docker Compose enables it on first startup. For archives or the installation script, [install and enable the component](install.md#install-official-components).

## Sign in

Open `http://127.0.0.1:7650` or your configured `base_url` and enter the management token.

On first local access, copy the displayed token and confirm you have saved it. You can also read it with `alonabot admin token show --data-dir <data-directory>`. Credentials are stored in `admin_token`.

## Pages

| Page | Purpose |
| --- | --- |
| Overview | Runtime status, resource usage, message counts, and model usage statistics |
| Plugins | Install, enable, disable, update, and edit configuration. Pages supplied by plugins and Adapters, such as QR sign-in, open from here and also appear in the side navigation |
| Store | Browse components, upload platform archives, or build from GitHub source |
| Bot accounts | Add, edit, start, and stop accounts |
| Profiles | Assign different settings to groups; see [Profiles](profiles.md) |
| Permissions | Set command access and rename commands |
| Logs and traces | View live logs, inspect trace spans and Agent execution records, and configure capture and tiered retention |
| Live tasks | View active Agent turns, cancel running tasks, and approve or deny pending tool confirmations |
| Data | View and edit plugin data |
| Settings | Core settings, download mirrors, render service status checks, and test rendering |

The interface supports Chinese and English, with light and dark themes. Change the font size under **Settings → General**, where you can preview it before saving. These preferences are stored only in the current browser.

Without a browser, manage components through the [CLI](manage.md) or automate operations via the [Admin API](../reference/admin-api.md).

## Track component installs and updates

Routine installs can start directly from the store. When prompted to choose an Adapter, confirm a source or review affected components, check the repository, version and impact in the preview. The floating progress panel tracks concurrent tasks across pages. Return to a pending confirmation or cancel an install when the action is available.

Open **Plugins** to check versions and update a component. If space is low, check build caches and staging files under [Logs & cache storage](settings.md#storage).

## Render service status and test rendering

After saving the render service toggle, endpoint, and token in Settings, you can check live service health (including `/healthz` and the `restricted` capability) and run a test render to verify credentials, engine readiness, and preview output. See [Render service](settings.md#render-service).

## Edit plugin configuration

Check the selected [preset](profiles.md#presets) first. To customize one group, assign its Profile an independent preset. Edit overridable fields in that preset and global fields in the default preset.

Click **Save** at the bottom after editing, and the settings are applied right away. **Discard** restores the previous values. You are prompted before leaving a page with unsaved changes.

Core applies changes in place or restarts the component automatically according to field policy. Check the status in the form. If a change fails, the form retains your input so you can correct it and retry.

## View saved secrets {#saved-secrets}

When you open a configuration form after signing in, WebUI automatically [fetches the saved secrets](../reference/admin-api.md#reveal) for that form. Values are masked by default. You can view them without entering the management token again.

Each secret field has its own eye icon. Click it to show the value and click again to hide it. To replace a key, enter a new value and save.

To clear an optional secret, select **Restore default** next to the field. Select **Save** in component settings or **Save changes** in account settings. To keep the original value, select **Undo reset** before saving. Resetting a whole key list restores its default value. For example, this clears all Firecrawl keys.

For example, open the **WebSearch** plugin settings, turn on **Enable web search**, and set **Web search provider** to **Firecrawl**. In the **Firecrawl API keys** list, clicking the eye icon in the second row shows or hides only that key. The other rows stay as they are. The same controls work for each key in a model provider’s API key list.

## Replace the interface

WebUI is itself a component. You can replace it with a community interface:

```sh
alonabot plugin install <webui-component> --replace --yes
```
