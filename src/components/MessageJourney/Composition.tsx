import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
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
import {
  COMMAND,
  CORE,
  HEIGHT,
  REPLY,
  STATIONS,
  STEP_STARTS,
  STEPS,
  WIDTH,
  stepAt,
  type StationId,
} from "./scenes";

const center = (id: StationId) => {
  const s = STATIONS[id];
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
};

const along = (path: StationId[], progress: number) => {
  if (path.length === 1) return center(path[0]);
  const t = progress * (path.length - 1);
  const i = Math.min(Math.floor(t), path.length - 2);
  const a = center(path[i]);
  const b = center(path[i + 1]);
  const k = t - i;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
};

const Box: React.FC<{ id: StationId; lang: Lang; active: boolean; tone?: "primary" | "secondary" | "success" }> = ({
  id,
  lang,
  active,
  tone = "primary",
}) => {
  const s = STATIONS[id];
  const stroke = active
    ? tone === "secondary"
      ? STAGE_COLORS.secondary
      : tone === "success"
        ? STAGE_COLORS.success
        : STAGE_COLORS.primary
    : STAGE_COLORS.line;
  const fill = active
    ? tone === "secondary"
      ? STAGE_COLORS.secondarySoft
      : tone === "success"
        ? STAGE_COLORS.successSoft
        : STAGE_COLORS.primarySoft
    : STAGE_COLORS.surface;

  return (
    <g>
      <rect
        x={s.x}
        y={s.y}
        width={s.w}
        height={s.h}
        rx={12}
        fill={fill}
        stroke={stroke}
        strokeWidth={active ? 2.4 : 1.4}
      />
      <text
        x={s.x + s.w / 2}
        y={id === "user" || id === "plugin" ? s.y + 30 : s.y + s.h / 2 + 5.5}
        textAnchor="middle"
        fontSize={lang === "en" ? 14.5 : 16.5}
        fontWeight={active ? 700 : 550}
        fill={STAGE_COLORS.ink}
      >
        {s.label[lang]}
      </text>
    </g>
  );
};

const Bubble: React.FC<{
  x: number;
  y: number;
  text: string;
  mine: boolean;
  opacity?: number;
}> = ({ x, y, text, mine, opacity = 1 }) => {
  const w = Math.max(
    44,
    Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 15 : 8.8), 0) + 22,
  );
  const left = mine ? x - w : x;
  return (
    <g opacity={opacity}>
      <rect
        x={left}
        y={y}
        width={w}
        height={34}
        rx={10}
        fill={mine ? STAGE_COLORS.primary : STAGE_COLORS.surfaceElevated}
        stroke={mine ? "none" : STAGE_COLORS.line}
        strokeWidth={1.2}
      />
      <text
        x={left + 11}
        y={y + 22}
        fontSize={14}
        fontWeight={mine ? 600 : 500}
        style={{ fontFamily: FONT_MONO }}
        fill={mine ? STAGE_COLORS.primaryInk : STAGE_COLORS.ink}
      >
        {text}
      </text>
    </g>
  );
};

export const MessageJourneyComposition: React.FC<{ lang: Lang }> = ({ lang }) => {
  const frame = useCurrentFrame();
  const index = stepAt(frame);
  const step = STEPS[index];
  const local = frame - STEP_STARTS[index];
  const p = easeProgress(local, 0, step.durationInFrames * 0.62);
  const id = (name: string) => STEPS.findIndex((s) => s.id === name);
  const sendIndex = id("send");
  const wakeIndex = id("wake");
  const afterIndex = id("after");

  const typed = COMMAND.slice(
    0,
    Math.round(
      interpolate(frame, [6, 56], [0, COMMAND.length], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      }),
    ),
  );

  const request = index >= 1 && index < sendIndex ? along(step.path, p) : null;
  const replyPath = STEPS[sendIndex].reply!;
  const replyProgress = index === sendIndex ? p : index > sendIndex ? 1 : 0;
  const replyPos = index === sendIndex && p < 1 ? along(replyPath, p) : null;
  const replied = replyProgress >= 1;

  const pluginState =
    index < wakeIndex
      ? { zh: "休眠", en: "asleep" }
      : index === wakeIndex && p < 1
        ? { zh: "唤醒中…", en: "waking…" }
        : { zh: "运行中", en: "active" };

  const activeStation: StationId =
    index === sendIndex
      ? replyPos
        ? replyPath[Math.min(Math.floor(p * (replyPath.length - 1)), replyPath.length - 1)]
        : "user"
      : index === afterIndex
        ? "after"
        : step.path[step.path.length - 1];

  const afterLocal = index === afterIndex ? local : -1;
  const afterDot =
    afterLocal >= 0
      ? along(
          ["send", "after"],
          interpolate(afterLocal, [0, 42], [0, 1], {
            extrapolateRight: "clamp",
            easing: Easing.out(Easing.cubic),
          }),
        )
      : null;
  const archiveDot =
    afterLocal >= 0
      ? along(
          ["send", "archive"],
          interpolate(afterLocal, [0, 42], [0, 1], {
            extrapolateRight: "clamp",
            easing: Easing.out(Easing.cubic),
          }),
        )
      : null;

  const user = STATIONS.user;
  const plugin = STATIONS.plugin;

  return (
    <AbsoluteFill style={{ background: STAGE_COLORS.bg }}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height="100%"
        style={{ fontFamily: FONT_SANS }}
      >
        <StageBackdrop idPrefix="msg-journey" width={WIDTH} height={HEIGHT} />

        <StageHeader
          stepIndex={index}
          totalSteps={STEPS.length}
          title={step.title[lang]}
          subtitle={step.owner}
          opacity={index === 0 ? 1 : fadeIn(local, 0, 10)}
        />

        {/* Core 边界框 */}
        <rect
          x={CORE.x}
          y={CORE.y}
          width={CORE.w}
          height={CORE.h}
          rx={18}
          fill={STAGE_COLORS.bgSubtle}
          fillOpacity={0.68}
          stroke={STAGE_COLORS.primary}
          strokeDasharray="7 6"
          strokeWidth={1.6}
        />
        <BrandMarkGlyph x={CORE.x + 16} y={CORE.y + 12} size={26} />
        <text x={CORE.x + 50} y={CORE.y + 31} fontSize={18} fontWeight={750} fill={STAGE_COLORS.primary}>
          Core
        </text>
        <text
          x={CORE.x + CORE.w - 18}
          y={CORE.y + 30}
          textAnchor="end"
          fontSize={12.5}
          fill={STAGE_COLORS.muted}
          style={{ fontFamily: FONT_MONO }}
        >
          trace_id: tr_9f2a
        </text>

        {/* 拓扑导向虚线 */}
        <g fill="none" stroke={STAGE_COLORS.line} strokeWidth={1.6} strokeDasharray="4 4">
          <line x1={248} y1={360} x2={270} y2={360} />
          <path d="M 418 360 H 436 V 200 H 454" />
          <line x1={606} y1={200} x2={626} y2={200} />
          <line x1={778} y1={200} x2={798} y2={200} />
          <line x1={950} y1={200} x2={970} y2={200} />
          <line x1={1046} y1={232} x2={1046} y2={328} />
          <line x1={970} y1={360} x2={950} y2={360} />
          <line x1={950} y1={398} x2={1148} y2={398} />
          <path d="M 1148 456 H 1046 V 520 H 778" />
          <line x1={626} y1={520} x2={606} y2={520} />
          <line x1={778} y1={520} x2={798} y2={520} />
          <path d="M 626 520 H 344 V 392" />
        </g>

        {(Object.keys(STATIONS) as StationId[]).map((s) => (
          <Box
            key={s}
            id={s}
            lang={lang}
            active={s === activeStation || (index === afterIndex && (s === "archive" || s === "after"))}
            tone={s === "archive" ? "secondary" : s === "after" || (index === sendIndex && s === "send") ? "success" : "primary"}
          />
        ))}

        {/* 聊天气泡 */}
        <Bubble x={user.x + user.w - 14} y={user.y + 62} text={typed} mine opacity={typed ? 1 : 0} />
        <Bubble x={user.x + 14} y={user.y + 116} text={REPLY[lang]} mine={false} opacity={replied ? 1 : 0} />

        {/* 插件运行态 */}
        <text
          x={plugin.x + plugin.w / 2}
          y={plugin.y + 114}
          textAnchor="middle"
          fontSize={15}
          fill={index < wakeIndex ? STAGE_COLORS.muted : STAGE_COLORS.success}
          fontWeight={650}
          style={{ fontFamily: FONT_MONO }}
        >
          {pluginState[lang]}
        </text>
        {index < wakeIndex ? (
          <text
            x={plugin.x + plugin.w / 2}
            y={plugin.y + 156}
            textAnchor="middle"
            fontSize={24}
            fill={STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            zZ
          </text>
        ) : null}

        {/* 命令拆分标注 */}
        {index === id("command") ? (
          <g
            opacity={fadeIn(local, 8, 24)}
            style={{ fontFamily: FONT_MONO }}
            fontSize={14.5}
          >
            <rect
              x={STATIONS.command.x - 16}
              y={STATIONS.command.y + 74}
              width={186}
              height={32}
              rx={8}
              fill={STAGE_COLORS.surface}
              stroke={STAGE_COLORS.line}
              strokeWidth={1.2}
            />
            <text x={STATIONS.command.x - 4} y={STATIONS.command.y + 95} fill={STAGE_COLORS.muted}>
              /
            </text>
            <text x={STATIONS.command.x + 8} y={STATIONS.command.y + 95} fill={STAGE_COLORS.primary} fontWeight={700}>
              todo add
            </text>
            <text x={STATIONS.command.x + 92} y={STATIONS.command.y + 95} fill={STAGE_COLORS.secondary}>
              buy milk
            </text>
          </g>
        ) : null}

        {/* 运动包体 */}
        {request ? (
          <g>
            <circle cx={request.x} cy={request.y} r={16} fill={STAGE_COLORS.primarySoft} />
            <circle cx={request.x} cy={request.y} r={9} fill={STAGE_COLORS.primary} />
          </g>
        ) : null}
        {replyPos ? (
          <g>
            <circle cx={replyPos.x} cy={replyPos.y} r={16} fill={STAGE_COLORS.successSoft} />
            <circle cx={replyPos.x} cy={replyPos.y} r={9} fill={STAGE_COLORS.success} />
          </g>
        ) : null}
        {afterDot ? (
          <circle
            cx={afterDot.x}
            cy={afterDot.y}
            r={9}
            fill="none"
            stroke={STAGE_COLORS.success}
            strokeWidth={3}
            strokeDasharray="4 3"
          />
        ) : null}
        {archiveDot ? (
          <circle cx={archiveDot.x} cy={archiveDot.y} r={8} fill={STAGE_COLORS.secondary} />
        ) : null}
      </svg>
    </AbsoluteFill>
  );
};
