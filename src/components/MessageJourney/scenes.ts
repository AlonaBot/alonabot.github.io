import type { StageStep } from "../RemotionStage";
import type { Lang, LocalizedText } from "../RemotionStage/theme";

export type StationId =
  | "user"
  | "adapter"
  | "remote"
  | "queue"
  | "access"
  | "prehook"
  | "command"
  | "wake"
  | "plugin"
  | "send"
  | "archive"
  | "after";

export interface Station {
  x: number;
  y: number;
  w: number;
  h: number;
  label: LocalizedText;
}

export interface JourneyStep extends StageStep {
  path: StationId[];
  reply?: StationId[];
  owner: string;
}

export const FPS = 30;
export const WIDTH = 1280;
export const HEIGHT = 720;

const box = (x: number, y: number, label: LocalizedText, w = 152, h = 64): Station => ({
  x,
  y,
  w,
  h,
  label,
});

export const STATIONS: Record<StationId, Station> = {
  user: box(24, 240, { zh: "Telegram 用户", en: "Telegram user" }, 224, 240),
  adapter: box(270, 328, { zh: "Adapter 进程", en: "Adapter process" }, 148, 64),
  remote: box(454, 168, { zh: "入站核对", en: "Inbound check" }),
  queue: box(626, 168, { zh: "准入队列", en: "Admission queue" }),
  access: box(798, 168, { zh: "访问与权限", en: "Access & roles" }),
  prehook: box(970, 168, { zh: "PreEvent · 等待", en: "PreEvent · wait" }),
  command: box(970, 328, { zh: "命令匹配", en: "Command match" }),
  wake: box(798, 328, { zh: "唤醒 · 媒体", en: "Wake · media" }),
  send: box(626, 488, { zh: "出站预检 · 发送", en: "Preflight · send" }),
  archive: box(454, 488, { zh: "归档 · Trace", en: "Archive · Trace" }),
  after: box(798, 488, { zh: "AfterSend", en: "AfterSend" }),
  plugin: box(1148, 286, { zh: "todo 插件", en: "todo plugin" }, 112, 224),
};

export const CORE = { x: 436, y: 112, w: 698, h: 468 };
export const COMMAND = "/todo add buy milk";
export const REPLY: LocalizedText = { zh: "已添加：buy milk", en: "Added: buy milk" };

export const STEPS: JourneyStep[] = [
  {
    id: "type",
    durationInFrames: 70,
    path: ["user"],
    title: { zh: "用户发送命令", en: "The user sends a command" },
    detail: {
      zh: "用户在 Telegram 里输入 /todo add buy milk，平台把消息推送给对应的 Adapter 实例。",
      en: "The user sends /todo add buy milk in Telegram; the platform pushes the update to the matching Adapter instance.",
    },
    owner: "Platform",
  },
  {
    id: "inbound",
    durationInFrames: 85,
    path: ["user", "adapter", "remote"],
    title: { zh: "入站核对与可信身份重建", en: "Inbound check and trusted identity rebuild" },
    detail: {
      zh: "Adapter 通过 Wire Session 提交事件。Core 核对实例归属、持久化接收游标、分配 trace_id，并重写事件 ID、来源与平台权限——绝不直接信任 Adapter 自报字段。",
      en: "The Adapter submits the event over its Wire Session. Core checks instance ownership, persists the receive cursor, assigns a trace_id, and rewrites event ID, source, and platform permissions.",
    },
    owner: "Inbound · Identity",
  },
  {
    id: "queue",
    durationInFrames: 60,
    path: ["remote", "queue"],
    title: { zh: "预算准入与 FIFO 队列", en: "Budget admission and FIFO dispatch" },
    detail: {
      zh: "Router 按条数、字节和全局预算即时准入；预算耗尽直接返回 queue full，不阻塞 Session 读循环。通过准入后按 FIFO 交给派发协程。",
      en: "Router admits the event against count, byte, and global budgets; exhaustion returns queue full immediately without blocking the Session read loop.",
    },
    owner: "Router · Budget",
  },
  {
    id: "access",
    durationInFrames: 60,
    path: ["queue", "access"],
    title: { zh: "会话访问与 Core 权限计算", en: "Conversation access and Core roles" },
    detail: {
      zh: "按当前会话生效的 Profile 规则判断是否允许触发机器人，并由 Core 设置计算 user / admin 身份（是否管理员只看 Core，不看平台群管）。若开启消息归档，入站内容同步落盘。",
      en: "Effective Profile rules decide whether the conversation may trigger the bot, and Core computes user/admin roles from its own settings. When archiving is enabled, inbound content is persisted.",
    },
    owner: "Policy · Profile",
  },
  {
    id: "prehook",
    durationInFrames: 60,
    path: ["access", "prehook"],
    title: { zh: "PreEvent Hook 与多轮等待", en: "PreEvent hooks and pending waits" },
    detail: {
      zh: "先执行 PreEvent Hook（可改写载荷或终止分发）。若某插件正处于延续等待（Wait），匹配的下一条消息在此被直接接走，不再进入命令匹配。",
      en: "PreEvent hooks run first and may rewrite payloads or stop propagation. If a plugin is awaiting a follow-up via Wait, matching messages are claimed here before command matching.",
    },
    owner: "Hook · Continuation",
  },
  {
    id: "command",
    durationInFrames: 65,
    path: ["prehook", "command"],
    title: { zh: "命令前缀解析与参数绑定", en: "Prefix parsing and argument binding" },
    detail: {
      zh: "用当前会话生效的命令前缀切出 todo add，命中 todo 插件登记的路由，并把 buy milk 按 Handler 签名或结构体标签绑定为参数。",
      en: "Using the conversation's effective prefixes, Core parses todo add, matches the todo plugin's route, and binds buy milk from the Handler signature or struct tags.",
    },
    owner: "Command Router",
  },
  {
    id: "wake",
    durationInFrames: 90,
    path: ["command", "wake", "plugin"],
    title: { zh: "按需唤醒插件与签发媒体 Grant", en: "Wake plugin on demand and grant media" },
    detail: {
      zh: "插件处于休眠态时，Waker 启动进程等待 ACTIVATED，醒来后复核代次、路由和命令权限，随后为目标 Session 签发媒体读取令牌并调用 Handler。",
      en: "If the plugin is hibernating, Waker starts its process and waits for ACTIVATED, re-checks generation, route, and permissions, issues media grants, and invokes the Handler.",
    },
    owner: "Waker · Media",
  },
  {
    id: "send",
    durationInFrames: 95,
    path: ["plugin"],
    reply: ["plugin", "send", "adapter", "user"],
    title: { zh: "出站预检、BeforeSend 与回执确认", en: "Outbound preflight, BeforeSend, and receipt" },
    detail: {
      zh: "插件调用 c.Reply。消息服务校验发送策略与平台能力预检、运行 BeforeSend Hook、预留 AfterSend 容量后只调用一次 Adapter 发送，返回含 SendAccepted / SendUnknown 的统一回执。",
      en: "The plugin calls c.Reply. The message service checks send policy and format preflight, runs BeforeSend hooks, reserves AfterSend capacity, invokes the Adapter once, and returns a unified Receipt.",
    },
    owner: "Message Service",
  },
  {
    id: "after",
    durationInFrames: 85,
    path: ["plugin"],
    title: { zh: "归档确认、Trace 落盘与 AfterSend", en: "Archive confirmation, Trace, and AfterSend" },
    detail: {
      zh: "平台确认的正文写入消息归档，本次调用的 Span 与日志关联到同一 trace_id；AfterSend Hook 作为异步独立任务观察结果，绝不拖慢用户回复。",
      en: "Platform-confirmed outbound text is written to the message archive, Spans and logs attach to the same trace_id, and AfterSend hooks observe asynchronously without delaying the reply.",
    },
    owner: "Archive · Trace · Hook",
  },
];

export const STEP_STARTS = STEPS.reduce<number[]>((starts, _step, i) => {
  starts.push(i === 0 ? 0 : starts[i - 1] + STEPS[i - 1].durationInFrames);
  return starts;
}, []);

export const DURATION =
  STEP_STARTS[STEPS.length - 1] + STEPS[STEPS.length - 1].durationInFrames;

export const stepAt = (frame: number): number => {
  for (let i = STEPS.length - 1; i >= 0; i--) {
    if (frame >= STEP_STARTS[i]) return i;
  }
  return 0;
};
