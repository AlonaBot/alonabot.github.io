// 按读者角色拆分为四套独立侧边栏：部署与使用、开发指南、核心原理、参考。
import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  usageSidebar: [
    "index",
    {
      type: "category",
      label: "部署与配置",
      items: [
        "usage/install",
        "usage/settings",
        "usage/webui",
        "usage/profiles",
      ],
    },
    {
      type: "category",
      label: "平台接入",
      items: [
        "platforms/index",
        "platforms/telegram",
        "platforms/onebot11",
      ],
    },
    {
      type: "category",
      label: "日常运维与 AI",
      items: [
        "usage/manage",
        "usage/agent",
      ],
    },
  ],

  developSidebar: [
    "quick-start",
    {
      type: "category",
      label: "插件基础",
      items: [
        "tutorial/project",
        "tutorial/commands",
        "tutorial/messages",
        "tutorial/config",
        "tutorial/storage",
        "tutorial/conversation",
        "tutorial/testing",
      ],
    },
    {
      type: "category",
      label: "消息与交互",
      items: [
        "advanced/matching",
        "advanced/permissions",
        "advanced/buttons",
        "advanced/messaging",
        "advanced/media",
        "advanced/render",
        "advanced/schedule",
      ],
    },
    {
      type: "category",
      label: "AI 与 Agent 开发",
      items: [
        "advanced/llm",
        "advanced/tools",
        "advanced/agent-sdk",
        "advanced/agent-goals",
        "advanced/agent-hooks",
      ],
    },
    {
      type: "category",
      label: "协作与插件进阶",
      items: [
        "advanced/services",
        "advanced/history",
        "advanced/hooks",
        "advanced/config",
        "advanced/gorm",
        "advanced/subplugins",
        "advanced/http",
        "advanced/i18n",
        "advanced/packages",
      ],
    },
    {
      type: "category",
      label: "测试、集成与发布",
      items: [
        "advanced/testing",
        "platforms/development",
        "tutorial/embedded",
        "tutorial/standalone-adapter",
        "advanced/publish",
      ],
    },
    {
      type: "category",
      label: "平台专属 SDK",
      items: [
        "platforms/telegram-sdk",
        "platforms/onebot11-sdk",
      ],
    },
    {
      type: "category",
      label: "开发 Adapter",
      items: [
        "develop/adapter",
        "develop/adapter-messaging",
        "develop/adapter-extensions",
        "develop/adapter-http",
        "develop/rules",
      ],
    },
  ],

  internalsSidebar: [
    "internals/architecture",
    "internals/routing-and-delivery",
    "internals/lifecycle",
    "internals/storage-and-state",
    "internals/execution-and-safety",
    "internals/wire-protocol",
    "internals/status",
  ],

  referenceSidebar: [
    "reference/cli",
    "reference/admin-api",
    "reference/config-schema",
    "reference/events",
    "reference/errors",
    "reference/glossary",
  ],
};

export default sidebars;
