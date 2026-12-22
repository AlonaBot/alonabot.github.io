import type { LocalizedText } from "../RemotionStage/theme";

export const HERO_FPS = 30;
export const HERO_WIDTH = 680;
export const HERO_HEIGHT = 380;
export const HERO_SCENE_FRAMES = 120; // 每幕 4 秒，节奏从容清晰
export const HERO_DURATION = HERO_SCENE_FRAMES * 4; // 16 秒 4 幕完整循环

export type HeroSceneId = "command" | "wake" | "agent" | "reload";

export interface HeroSceneMeta {
  id: HeroSceneId;
  start: number;
  end: number;
  tone: "primary" | "secondary" | "success";
  triggerLabel: LocalizedText;
  badge: LocalizedText;
  caption: LocalizedText;
  metric: LocalizedText;
}

export const HERO_SCENES: readonly HeroSceneMeta[] = [
  {
    id: "command",
    start: 0,
    end: HERO_SCENE_FRAMES,
    tone: "primary",
    triggerLabel: { zh: "指令路由", en: "Command" },
    badge: { zh: "进程隔离路由", en: "Isolated routing" },
    caption: {
      zh: "CMD /todo add → Core 鉴权 → Plugin A 回复",
      en: "CMD /todo add → Core auth → Plugin A reply",
    },
    metric: { zh: "延迟 1.8 ms", en: "1.8 ms" },
  },
  {
    id: "wake",
    start: HERO_SCENE_FRAMES,
    end: HERO_SCENE_FRAMES * 2,
    tone: "secondary",
    triggerLabel: { zh: "休眠唤醒", en: "Sleep & Wake" },
    badge: { zh: "空闲休眠 · 按需唤醒", en: "Sleep & wake" },
    caption: {
      zh: "事件抵达 → Core 瞬时拉起休眠进程（0 → 14 MB）",
      en: "Event arrives → Core spawns sleeping plugin (0 → 14 MB)",
    },
    metric: { zh: "0 → 14 MB", en: "0 → 14 MB" },
  },
  {
    id: "agent",
    start: HERO_SCENE_FRAMES * 2,
    end: HERO_SCENE_FRAMES * 3,
    tone: "primary",
    triggerLabel: { zh: "工具审批", en: "Tool Approval" },
    badge: { zh: "AI 工具与人工确认", en: "Agent tool approval" },
    caption: {
      zh: "Agent 请求工具 → Core 策略拦截 → WebUI 放行",
      en: "Agent calls tool → Core policy gate → WebUI approves",
    },
    metric: { zh: "策略 CONFIRM", en: "POLICY CONFIRM" },
  },
  {
    id: "reload",
    start: HERO_SCENE_FRAMES * 3,
    end: HERO_SCENE_FRAMES * 4,
    tone: "success",
    triggerLabel: { zh: "热重载隔离", en: "Gen Reload" },
    badge: { zh: "代次切换 · 故障隔离", en: "Gen swap & isolation" },
    caption: {
      zh: "Plugin A 切换 gen #3 → #4，其余组件全程不断流",
      en: "Plugin A swaps gen #3 → #4 while peers keep serving",
    },
    metric: { zh: "零中断切换", en: "0 DOWNTIME" },
  },
] as const;

export const HERO_LABELS = {
  platforms: { zh: "聊天平台", en: "Platforms" },
  platformSub: { zh: "Telegram · QQ · OneBot", en: "Telegram · QQ · OneBot" },
  adapter: { zh: "Adapter 进程", en: "Adapter" },
  adapterSub: { zh: "协议 3.0 · 多实例", en: "Proto 3.0 · Instances" },
  coreSub: { zh: "路由 · 鉴权 · 代次", en: "Route · Auth · Gen" },
  pluginA: { zh: "插件 A", en: "Plugin A" },
  pluginB: { zh: "插件 B", en: "Plugin B" },
  agent: { zh: "Agent 进程", en: "Agent" },
  webui: { zh: "WebUI 控制台", en: "WebUI Console" },
  active: { zh: "运行中", en: "ACTIVE" },
  sleep: { zh: "休眠中", en: "SLEEP" },
  waking: { zh: "拉起中", en: "WAKING" },
  draining: { zh: "排空中", en: "DRAIN" },
  approveBtn: { zh: "批准放行 ✓", en: "APPROVE ✓" },
  isolated: { zh: "隔离稳态", en: "ISOLATED" },
  pause: { zh: "暂停动画", en: "Pause animation" },
  play: { zh: "继续播放", en: "Play animation" },
} as const;
