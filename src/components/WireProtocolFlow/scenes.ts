import { computeStepStarts, computeTotalDuration, stepIndexAt, type StageStep } from "../RemotionStage";

export const FPS = 30;
export const WIDTH = 1280;
export const HEIGHT = 660;

export const STEPS: StageStep[] = [
  {
    id: "frame",
    durationInFrames: 85,
    title: { zh: "长度前缀帧（4B Big-Endian + Protobuf）", en: "Length-prefixed framing (4B BE + Protobuf)" },
    detail: {
      zh: "无论经本机 TCP（缺省）还是 stdio 传输，每一帧都由 4 字节大端无符号长度与 Protobuf Envelope 组成，单帧上限 4 MiB。长度为 0、超限或解码失败时立即断开连接。",
      en: "Over local TCP (default) or stdio, every frame is a 4-byte big-endian unsigned length plus a Protobuf Envelope up to 4 MiB. Zero length, overflow, or decode errors close the connection immediately.",
    },
    owner: "Frame ≤ 4 MiB",
  },
  {
    id: "handshake",
    durationInFrames: 95,
    title: { zh: "协议 3.0 握手与三阶段激活", en: "Protocol 3.0 handshake and three-phase activation" },
    detail: {
      zh: "组件先出示启动凭证发送 HELLO 协商主版本（3.0）与能力；Core 返回 HELLO_ACK 下发配置与数据库描述。随后经 REGISTER → PREPARED 完成准备提交，再经 ACTIVATE → ACTIVATED 开放业务调用。",
      en: "The component presents its launch token in HELLO to negotiate major version 3.0 and capabilities; Core replies with HELLO_ACK, then runs REGISTER → PREPARED before ACTIVATE → ACTIVATED opens traffic.",
    },
    owner: "HELLO · REGISTER · ACTIVATE",
  },
  {
    id: "multiplex",
    durationInFrames: 95,
    title: { zh: "双向多路复用与受控重入", en: "Bidirectional multiplexing and controlled reentrancy" },
    detail: {
      zh: "同一条 Session 上可同时进行多次双向 REQUEST / RESPONSE，按（方向 + call_id）配对、允许乱序返回。Handler 内反向调用 Core（如发消息、查配置）会携带 parent_call_id 与不晚于父调用的 deadline。",
      en: "A single Session multiplexes concurrent bidirectional REQUEST/RESPONSE calls matched by (direction, call_id) in any order. Nested calls from a Handler carry parent_call_id and a deadline no later than the parent.",
    },
    owner: "call_id · parent_call_id · deadline",
  },
  {
    id: "cancel-timeout",
    durationInFrames: 85,
    title: { zh: "取消、超时与无自动重试语义", en: "Cancel, timeout, and no automatic side-effect retries" },
    detail: {
      zh: "CANCEL 只是请求对方停止，对方可能已完成；超时同样不代表未执行。因此协议层绝不自动重试发消息等有副作用的调用，而把取消或超时错误交由组件代码决策。",
      en: "CANCEL only asks the peer to stop, and timeouts do not prove non-execution. The wire layer never auto-retries side-effecting calls like sending messages; SDK returns the error for caller handling.",
    },
    owner: "CANCEL · No Auto-Retry",
  },
];

export const STEP_STARTS = computeStepStarts(STEPS);
export const DURATION = computeTotalDuration(STEPS);
export const stepAt = (frame: number) => stepIndexAt(STEP_STARTS, frame);
