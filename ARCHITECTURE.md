# 仓库架构

本站使用 Docusaurus 生成静态页面，中文为默认语言，英文使用独立正文和界面翻译。

## 目录

| 路径 | 职责 |
| --- | --- |
| `docs/` | 中文正文：教程、平台接入、进阶、部署、组件开发、参考与内部原理 |
| `i18n/en/docusaurus-plugin-content-docs/current/` | 与中文路径对应的英文正文 |
| `i18n/` | 导航、页脚、搜索与文档分类等界面翻译 |
| `src/pages/` | 首页、插件商店入口及首页布局样式 |
| `src/components/RemotionStage/` | 统一 Remotion 展示壳（`ambient` / `stepped` 双模式、明暗联动、双语与降级） |
| `src/components/HeroArchitecture/` | 首页 Core 架构交互动效 |
| `src/components/MessageJourney/`、`LifecycleGenerations/`、`WireProtocolFlow/`、`ExecutionConfirmFlow/` | 核心原理章节的 Remotion 步骤同步演示 |
| `src/components/PluginStore/` | 官方快照读取、商店卡片与搜索筛选 |
| `src/css/custom.css` | 全站阅读样式、双极品牌主题变量（亮色白+蓝 / 深色橙+黑） |
| `static/img/` | 品牌标志、Social Card 与双语静态架构图示 |
| `CONTEXT.md` | 站点领域词汇表（与主仓库术语表对齐） |
| `sidebars.ts` | 文档分组与阅读顺序 |
| `docusaurus.config.ts` | 站点、语言、插件、导航与构建配置 |
| `.github/workflows/build.yml` | PR 构建检查和 GitHub Pages 部署 |

## 页面与语言

正文以 Markdown 编写，代码块由构建过程高亮。首页使用 React，通过 Docusaurus 翻译接口选择文字。英文正文与中文保持相同的相对路径；内部文档链接由 Docusaurus 解析为对应语言的页面地址。

图示以 SVG 保存，需要英文标签时使用英文副本。静态资源经站点 base URL 解析，支持根路径和子路径部署。

插件商店位于 `/store` 和 `/en/store`。浏览器读取 `AlonaBot/plugin-store` 仓库 `index` 分支的 `store.json` 概要，默认只读取对应版本目录下的目标页（每页 12 项）。搜索、筛选或升序排列时读取该版本的 `search.json`。页面随官方快照更新，无需重新构建站点。搜索和角色筛选保存在 URL 的 `q`、`role` 参数中。卡片优先显示快照 `icon_url` 提供的组件 logo，缺少或图片加载失败时使用默认 SVG 图标。AlonaBot 组织的仓库显示官方认证徽章；社区仓库显示 GitHub 所属用户或组织的头像与名称。名称与仓库链接至 GitHub，版本链接至对应 Release；卡片外链均在新标签页打开。

## 构建与发布

`npm run build` 构建两种语言，输出至 `build/`；链接与锚点错误会使构建失败。本地搜索索引随页面生成。

`SITE_URL` 设置站点域名，`BASE_URL` 设置部署子路径。组织站仓库为 `AlonaBot/alonabot.github.io`，Pages 使用 `BASE_URL=/` 发布到 `https://alonabot.github.io/`；中文正文位于 `/docs`，英文首页与正文分别位于 `/en/` 和 `/en/docs`。

GitHub Actions 在 PR 中检查构建，合并到 `main` 后构建并部署 Pages。手动工作流也可选择部署。
