# 文档维护约定

- 以当前 SDK、组件实现及主仓库 spec 核对接口、命令和示例；发现差异时修正文档。
- 正文描述 AlonaBot v0.7.0 的现行用法。删除旧版流程、升级说明和已知限制列表。
- 每页围绕一个操作或主题组织，保留必要参数、步骤和可执行示例，删除重复导语、空泛修饰和自我说明。
- 保留准确的专业术语，遵循根目录 `CONTEXT.md` 与 `docs/reference/glossary.md` 的规范称呼（如实例、代次、配置修订号、Wire Session 与聊天会话 SID）。标题表达机制或用途。
- 中文正文位于 `docs/`；英文正文位于 `i18n/en/docusaurus-plugin-content-docs/current/`，保持相同路径并同步内容。英文页面的说明、注释与图示使用英文；语言教学示例可保留目标语言。
- Telegram、OneBot 11 的接入与专属 SDK 用法放在平台章节，通用教程使用统一 SDK。
- 命令简洁、可直接执行，优先采用 Linux / macOS / Windows 通用的写法，避免 `fish`、POSIX 临时变量赋值、单引号和子壳语法，也避免 `bin/*` 等通配执行语法；确需区分终端时使用 `<Tabs groupId="shell">` 同步提供 `Linux / macOS` 与 `Windows (PowerShell)`。
- 配色遵循双极品牌色板：亮色为白底青蓝（`#FFFFFF` / `#0E7C92`），深色为炭黑信号橙（`#090B0E` / `#FF8A2B`，青蓝作辅色）；检查明暗主题与移动端实际效果。
- 新增依赖须先获得维护者同意。
- 修改后运行 `npm run typecheck`、`npm run build` 与 `git diff --check`；检查中英文页面、内部链接与对应图示。
- README 保持简短；贡献流程放在 CONTRIBUTING，目录与构建架构放在 ARCHITECTURE。
