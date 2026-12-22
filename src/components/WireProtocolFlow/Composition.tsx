import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import {
  BrandMarkGlyph,
  easeProgress,
  fadeIn,
  FONT_MONO,
  FONT_SANS,
  STAGE_COLORS,
  StageBackdrop,
  StageHeader,
  type Lang,
} from "../RemotionStage/theme";
import { HEIGHT, STEP_STARTS, STEPS, WIDTH, stepAt } from "./scenes";

export const WireProtocolFlowComposition: React.FC<{ lang: Lang }> = ({ lang }) => {
  const frame = useCurrentFrame();
  const index = stepAt(frame);
  const step = STEPS[index];
  const local = frame - STEP_STARTS[index];
  const p = easeProgress(local, 8, step.durationInFrames - 14);
  const zh = lang === "zh";

  const handshakeRows = [
    { dir: "c2core", label: "HELLO (token, proto 3.0, caps)", y: 204, start: 0.0 },
    { dir: "core2c", label: "HELLO_ACK (config, db_spec)", y: 266, start: 0.2 },
    { dir: "c2core", label: "REGISTER (commands, events, rpc, tools)", y: 328, start: 0.4 },
    { dir: "core2c", label: "PREPARED → ACTIVATE", y: 390, start: 0.62 },
    { dir: "c2core", label: "ACTIVATED (ready for traffic)", y: 452, start: 0.8 },
  ];

  return (
    <AbsoluteFill style={{ background: STAGE_COLORS.bg }}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height="100%"
        style={{ fontFamily: FONT_SANS }}
      >
        <StageBackdrop idPrefix="wire-proto" width={WIDTH} height={HEIGHT} />

        <StageHeader
          stepIndex={index}
          totalSteps={STEPS.length}
          title={step.title[lang]}
          subtitle={step.owner}
          opacity={index === 0 ? 1 : fadeIn(local, 0, 10)}
        />

        {/* Step 0: 帧字节解剖 */}
        {index === 0 ? (
          <g opacity={1}>
            <rect x={80} y={150} width={1120} height={190} rx={16} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} strokeWidth={1.5} />
            <text x={112} y={190} fontSize={16} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "Wire 帧结构（TCP / stdio 共用）" : "Wire frame layout (shared by TCP & stdio)"}
            </text>

            {/* 4B Length */}
            <rect x={112} y={214} width={220} height={96} rx={12} fill={STAGE_COLORS.primarySoft} stroke={STAGE_COLORS.primary} strokeWidth={2.2} />
            <text x={222} y={252} textAnchor="middle" fontSize={18} fontWeight={750} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
              uint32 length
            </text>
            <text x={222} y={282} textAnchor="middle" fontSize={13.5} fill={STAGE_COLORS.ink}>
              {zh ? "4 字节 · 大端 · ≤ 4 MiB" : "4 bytes · Big-Endian · ≤ 4 MiB"}
            </text>

            {/* Protobuf Envelope */}
            <rect x={348} y={214} width={820} height={96} rx={12} fill={STAGE_COLORS.bgSubtle} stroke={STAGE_COLORS.secondary} strokeWidth={1.8} />
            <text x={374} y={244} fontSize={15} fontWeight={700} fill={STAGE_COLORS.secondary} style={{ fontFamily: FONT_MONO }}>
              Protobuf Envelope
            </text>
            {["type", "call_id", "parent_call_id", "trace_id", "deadline", "payload"].map((field, idx) => (
              <g key={field} transform={`translate(${374 + idx * 130} 258)`}>
                <rect
                  width={120}
                  height={36}
                  rx={7}
                  fill={STAGE_COLORS.surface}
                  stroke={idx === Math.floor(p * 6) % 6 ? STAGE_COLORS.primary : STAGE_COLORS.line}
                  strokeWidth={idx === Math.floor(p * 6) % 6 ? 2 : 1.2}
                />
                <text
                  x={60}
                  y={23}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={600}
                  fill={STAGE_COLORS.ink}
                  style={{ fontFamily: FONT_MONO }}
                >
                  {field}
                </text>
              </g>
            ))}

            {/* 传输通道约束卡 */}
            <rect x={80} y={376} width={540} height={176} rx={14} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} />
            <text x={112} y={414} fontSize={16} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "TCP（缺省）与 stdio 传输" : "TCP (default) and stdio transport"}
            </text>
            <text x={112} y={448} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.muted}>
              {zh ? "• TCP：Core 监听本机随机端口，组件凭启动 token 连接" : "• TCP: Core listens on loopback ephemeral port with launch token"}
            </text>
            <text x={112} y={480} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.muted}>
              {zh ? "• stdio：stdin / stdout 专供协议帧，日志一律写 stderr" : "• stdio: stdin/stdout carry wire frames only; logs go to stderr"}
            </text>
            <text x={112} y={512} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.secondary} fontWeight={600}>
              {zh ? "• 禁止向 stdout 打印 fmt.Println，否则立即破坏帧边界" : "• Never write fmt.Println to stdout or framing breaks"}
            </text>

            <rect x={660} y={376} width={540} height={176} rx={14} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} />
            <text x={692} y={414} fontSize={16} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "严格断连保护" : "Strict framing guard"}
            </text>
            <text x={692} y={448} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.muted}>
              {zh ? "• length == 0 或 length > 4 MiB → 直接断开连接" : "• length == 0 or > 4 MiB → drop connection immediately"}
            </text>
            <text x={692} y={480} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.muted}>
              {zh ? "• 同时在途调用数与字节预算超限 → 新调用即时失败不排队" : "• Exceeding in-flight call/byte budget fails fast without queueing"}
            </text>
            <text x={692} y={512} fontSize={zh ? 14 : 12.6} fill={STAGE_COLORS.primary} fontWeight={600}>
              {zh ? "• 主版本不匹配返回 FAILED_PRECONDITION" : "• Major version mismatch returns FAILED_PRECONDITION"}
            </text>
          </g>
        ) : null}

        {/* Steps 1, 2, 3 共用左右泳道（Component <-> Core） */}
        {index >= 1 ? (
          <g>
            {/* 左泳道：组件进程 */}
            <rect x={92} y={124} width={220} height={64} rx={12} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.secondary} strokeWidth={1.8} />
            <text x={202} y={162} textAnchor="middle" fontSize={17} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "组件进程" : "Component"}
            </text>
            <line x1={202} y1={188} x2={202} y2={580} stroke={STAGE_COLORS.line} strokeWidth={2} strokeDasharray="6 6" />

            {/* 右泳道：Core */}
            <rect x={968} y={124} width={220} height={64} rx={12} fill={STAGE_COLORS.surfaceElevated} stroke={STAGE_COLORS.primary} strokeWidth={2} />
            <BrandMarkGlyph x={988} y={142} size={28} />
            <text x={1094} y={162} textAnchor="middle" fontSize={17} fontWeight={750} fill={STAGE_COLORS.ink}>
              Core (Proto 3.0)
            </text>
            <line x1={1078} y1={188} x2={1078} y2={580} stroke={STAGE_COLORS.primary} strokeWidth={2} strokeDasharray="6 6" />

            {/* Step 1: 握手序列 */}
            {index === 1
              ? handshakeRows.map((row) => {
                  const localP = easeProgress(p, row.start, Math.min(1, row.start + 0.18));
                  const fromX = row.dir === "c2core" ? 202 : 1078;
                  const toX = row.dir === "c2core" ? 1078 : 202;
                  const curX = fromX + (toX - fromX) * localP;
                  const color = row.dir === "c2core" ? STAGE_COLORS.secondary : STAGE_COLORS.primary;
                  return (
                    <g key={row.label} opacity={localP > 0 ? 1 : 0.25}>
                      <line x1={fromX} y1={row.y} x2={curX} y2={row.y} stroke={color} strokeWidth={2.6} />
                      <circle cx={curX} cy={row.y} r={6} fill={color} />
                      <rect
                        x={410}
                        y={row.y - 26}
                        width={460}
                        height={28}
                        rx={7}
                        fill={STAGE_COLORS.surface}
                        stroke={localP > 0.05 ? color : STAGE_COLORS.line}
                        strokeWidth={1.2}
                      />
                      <text
                        x={640}
                        y={row.y - 7}
                        textAnchor="middle"
                        fontSize={13.5}
                        fontWeight={650}
                        fill={STAGE_COLORS.ink}
                        style={{ fontFamily: FONT_MONO }}
                      >
                        {row.label}
                      </text>
                    </g>
                  );
                })
              : null}

            {/* Step 2: 多路复用 & 受控重入 */}
            {index === 2 ? (
              <g>
                {/* 父调用 Core -> Component */}
                <line x1={1078} y1={236} x2={1078 - 876 * easeProgress(p, 0, 0.28)} y2={236} stroke={STAGE_COLORS.primary} strokeWidth={3} />
                <rect x={370} y={206} width={540} height={30} rx={8} fill={STAGE_COLORS.primarySoft} stroke={STAGE_COLORS.primary} />
                <text x={640} y={226} textAnchor="middle" fontSize={13.5} fontWeight={700} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
                  REQUEST call_id=10 · deadline=T+30s (Handler)
                </text>

                {/* 受控重入子调用 Component -> Core */}
                <g opacity={p > 0.25 ? 1 : 0.25}>
                  <line x1={202} y1={320} x2={202 + 876 * easeProgress(p, 0.28, 0.56)} y2={320} stroke={STAGE_COLORS.secondary} strokeWidth={3} />
                  <rect x={340} y={290} width={600} height={30} rx={8} fill={STAGE_COLORS.secondarySoft} stroke={STAGE_COLORS.secondary} />
                  <text x={640} y={310} textAnchor="middle" fontSize={12.6} fontWeight={700} fill={STAGE_COLORS.secondary} style={{ fontFamily: FONT_MONO }}>
                    REQUEST call_id=42 · parent=10 · deadline≤T+30s (core.message.send)
                  </text>
                </g>

                {/* 并发第二个调用乱序返回 */}
                <g opacity={p > 0.52 ? 1 : 0.25}>
                  <line x1={1078} y1={404} x2={1078 - 876 * easeProgress(p, 0.54, 0.78)} y2={404} stroke={STAGE_COLORS.success} strokeWidth={2.8} />
                  <rect x={390} y={374} width={500} height={30} rx={8} fill={STAGE_COLORS.successSoft} stroke={STAGE_COLORS.success} />
                  <text x={640} y={394} textAnchor="middle" fontSize={13.5} fontWeight={700} fill={STAGE_COLORS.success} style={{ fontFamily: FONT_MONO }}>
                    RESPONSE call_id=42 (Receipt: SendAccepted)
                  </text>
                </g>

                <g opacity={p > 0.74 ? 1 : 0.25}>
                  <line x1={202} y1={488} x2={202 + 876 * easeProgress(p, 0.76, 1)} y2={488} stroke={STAGE_COLORS.primary} strokeWidth={2.8} />
                  <rect x={420} y={458} width={440} height={30} rx={8} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.primary} />
                  <text x={640} y={478} textAnchor="middle" fontSize={13.5} fontWeight={700} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
                    RESPONSE call_id=10 (Handler done)
                  </text>
                </g>
              </g>
            ) : null}

            {/* Step 3: CANCEL / 超时语义 */}
            {index === 3 ? (
              <g>
                <line x1={202} y1={238} x2={1078} y2={238} stroke={STAGE_COLORS.primary} strokeWidth={2.6} />
                <rect x={400} y={208} width={480} height={30} rx={8} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.primary} />
                <text x={640} y={228} textAnchor="middle" fontSize={13.5} fontWeight={650} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
                  REQUEST call_id=51 (core.message.send)
                </text>

                <line x1={202} y1={328} x2={202 + 876 * easeProgress(p, 0.15, 0.55)} y2={328} stroke={STAGE_COLORS.danger} strokeWidth={2.8} strokeDasharray="8 5" />
                <rect x={410} y={298} width={460} height={30} rx={8} fill={STAGE_COLORS.dangerSoft} stroke={STAGE_COLORS.danger} />
                <text x={640} y={318} textAnchor="middle" fontSize={13.5} fontWeight={700} fill={STAGE_COLORS.danger} style={{ fontFamily: FONT_MONO }}>
                  CANCEL call_id=51 / DeadlineExceeded
                </text>

                <rect x={310} y={388} width={660} height={138} rx={14} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.secondary} strokeWidth={1.6} />
                <text x={340} y={426} fontSize={16} fontWeight={700} fill={STAGE_COLORS.ink}>
                  {zh ? "为什么协议绝不自动重试？" : "Why the protocol never retries automatically"}
                </text>
                <text x={340} y={458} fontSize={zh ? 14 : 12.8} fill={STAGE_COLORS.muted}>
                  {zh
                    ? "1. 远端平台可能已发出消息，盲目重试会导致群里重复刷屏或重复扣款。"
                    : "1. The platform may have already sent the message; blind retry causes duplicates."}
                </text>
                <text x={340} y={488} fontSize={zh ? 14 : 12.8} fill={STAGE_COLORS.primary} fontWeight={600}>
                  {zh
                    ? "2. Core 返回 SendUnknown 或取消/超时错误，由插件决定是否幂等重试。"
                    : "2. Core surfaces SendUnknown / Cancelled / DeadlineExceeded so plugins decide."}
                </text>
              </g>
            ) : null}
          </g>
        ) : null}
      </svg>
    </AbsoluteFill>
  );
};
