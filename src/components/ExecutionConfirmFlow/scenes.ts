import { computeStepStarts, computeTotalDuration, stepIndexAt, type StageStep } from "../RemotionStage";

export const FPS = 30;
export const WIDTH = 1280;
export const HEIGHT = 680;

export const STEPS: StageStep[] = [
  {
    id: "turn-start",
    durationInFrames: 85,
    title: { zh: "发起对话轮次（Turn）并登记实时任务", en: "Start a conversation Turn and register a live task" },
    detail: {
      zh: "用户消息或插件调用 agent.RunTurn 在目标会话排队执行，分配稳定的 run_id 并继承当前调用的 trace_id。WebUI 实时任务面板立即观测到该运行态任务，支持管理员随时取消。",
      en: "A user message or plugin agent.RunTurn queues a conversation turn with a stable run_id under the current trace_id. WebUI's live task view tracks it immediately and allows cancellation.",
    },
    owner: "RunTurn · trace_id · run_id",
  },
  {
    id: "policy-check",
    durationInFrames: 90,
    title: { zh: "按操作策略键检查工具与平台动作策略", en: "Evaluate policy by Tool Operation Key" },
    detail: {
      zh: "模型请求调用敏感工具或平台动作（如 mcp/files/write 或平台禁言动作）。Core 按「组件 ID + 完整操作名」的持久操作策略键匹配当前 Profile 策略：allow 直接放行、deny 立即拒绝、confirm 进入挂起审批。",
      en: "When the model invokes a sensitive tool or platform action, Core evaluates the current Profile by its persistent Tool Operation Key (component + full op name): allow, deny, or confirm.",
    },
    owner: "Tool Policy · Profile",
  },
  {
    id: "confirm-or-void",
    durationInFrames: 95,
    title: { zh: "人工确认审批，或在轮次终止时自动作废（void）", en: "Human approval, or automatic void on turn end" },
    detail: {
      zh: "命中 confirm 时，Core 挂起工具调用并向可信发起人或 WebUI 发出确认请求（含摘要与副作用级别）。用户或管理员批准后继续执行；若轮次被取消、超时或结束，Core 调用作废接口使待审项失效，避免迟到误批。",
      en: "On confirm, Core pauses the tool call and prompts the trusted actor or WebUI with summary and effect level. Approval resumes execution; if the turn cancels or ends, Core voids the pending request to prevent stale approvals.",
    },
    owner: "Confirm · Approve / Void",
  },
  {
    id: "record-usage",
    durationInFrames: 90,
    title: { zh: "执行记录、模型用量与分级保留落盘", en: "Persist execution records, usage stats, and tiered retention" },
    detail: {
      zh: "轮次完成后，官方 Agent 通过受隔离的内部服务上报执行记录与模型用量（Input/Output/Reasoning/Cache Token）。Core 写入 trace.sqlite，正文与预览按分层保留天数自动清理，汇总用量可长期留存并支持本人查询。",
      en: "When the turn finishes, the official Agent reports execution records and token usage over isolated internal services. Core stores them in trace.sqlite with tiered body/preview retention while keeping usage summaries queryable.",
    },
    owner: "trace.sqlite · Usage · Retention",
  },
];

export const STEP_STARTS = computeStepStarts(STEPS);
export const DURATION = computeTotalDuration(STEPS);
export const stepAt = (frame: number) => stepIndexAt(STEP_STARTS, frame);
