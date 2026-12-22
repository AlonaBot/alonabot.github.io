import React from "react";
import { Easing, interpolate } from "remotion";

export type Lang = "zh" | "en";
export type LocalizedText = Record<Lang, string>;

// 全部颜色引用站点 CSS 变量，随亮色（白+蓝）与深色（橙+黑）实时切换。
export const STAGE_COLORS = {
  bg: "var(--ifm-background-color)",
  bgSubtle: "var(--alona-bg-subtle)",
  surface: "var(--alona-surface)",
  surfaceElevated: "var(--alona-surface-elevated)",
  line: "var(--alona-line)",
  ink: "var(--alona-ink)",
  muted: "var(--alona-muted)",
  primary: "var(--ifm-color-primary)",
  primaryInk: "var(--alona-accent-ink)",
  primarySoft: "var(--alona-soft)",
  secondary: "var(--alona-secondary)",
  secondarySoft: "var(--alona-secondary-soft)",
  success: "var(--alona-success)",
  successSoft: "var(--alona-success-soft)",
  danger: "#ef4444",
  dangerSoft: "rgba(239, 68, 68, 0.14)",
  dot: "var(--alona-dot)",
  glowPrimary: "var(--alona-glow-primary)",
  glowSecondary: "var(--alona-glow-secondary)",
} as const;

export const FONT_SANS = "var(--ifm-font-family-base)";
export const FONT_MONO = "var(--ifm-font-family-monospace)";

export const easeProgress = (local: number, start: number, end: number): number =>
  interpolate(local, [start, end], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.cubic),
  });

export const fadeIn = (local: number, start = 0, end = 12): number =>
  interpolate(local, [start, end], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

// 三片旋转六边形品牌标识，保持与 static/img/logo.svg 几何一致。
export const BrandMarkGlyph: React.FC<{
  x: number;
  y: number;
  size?: number;
  opacity?: number;
}> = ({ x, y, size = 32, opacity = 1 }) => {
  const scale = size / 64;
  const petal =
    "M 33.90 6.60 L 50.32 16.08 Q 54.95 18.75 54.95 24.10 L 54.95 43.06 L 44.56 37.06 L 44.56 26.23 Q 44.56 24.75 43.28 24.01 L 33.90 18.60 Z";
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} opacity={opacity}>
      <path d={petal} fill="#22B8CF" />
      <path d={petal} fill={STAGE_COLORS.ink} transform="rotate(120 32 32)" />
      <path d={petal} fill="#FF8A2B" transform="rotate(240 32 32)" />
    </g>
  );
};

// 统一的画布背景：24px 点阵 + 主/辅双色径向微光。
export const StageBackdrop: React.FC<{
  idPrefix: string;
  width: number;
  height: number;
}> = ({ idPrefix, width, height }) => (
  <>
    <defs>
      <pattern
        id={`${idPrefix}-dots`}
        width="24"
        height="24"
        patternUnits="userSpaceOnUse"
      >
        <circle cx="12" cy="12" r="1.15" fill={STAGE_COLORS.dot} />
      </pattern>
      <radialGradient id={`${idPrefix}-glow-a`} cx="0.82" cy="0.16" r="0.52">
        <stop offset="0%" stopColor={STAGE_COLORS.glowPrimary} />
        <stop offset="100%" stopColor="transparent" />
      </radialGradient>
      <radialGradient id={`${idPrefix}-glow-b`} cx="0.14" cy="0.88" r="0.46">
        <stop offset="0%" stopColor={STAGE_COLORS.glowSecondary} />
        <stop offset="100%" stopColor="transparent" />
      </radialGradient>
    </defs>
    <rect x={0} y={0} width={width} height={height} fill={STAGE_COLORS.bg} />
    <rect x={0} y={0} width={width} height={height} fill={`url(#${idPrefix}-dots)`} />
    <rect x={0} y={0} width={width} height={height} fill={`url(#${idPrefix}-glow-a)`} />
    <rect x={0} y={0} width={width} height={height} fill={`url(#${idPrefix}-glow-b)`} />
  </>
);

export const StageHeader: React.FC<{
  stepIndex: number;
  totalSteps: number;
  title: string;
  subtitle?: string;
  opacity?: number;
}> = ({ stepIndex, totalSteps, title, subtitle, opacity = 1 }) => (
  <g opacity={opacity}>
    <rect
      x={36}
      y={28}
      width={68}
      height={28}
      rx={14}
      fill={STAGE_COLORS.primarySoft}
      stroke={STAGE_COLORS.primary}
      strokeWidth={1.2}
    />
    <text
      x={70}
      y={47}
      textAnchor="middle"
      fontSize={13}
      fontWeight={700}
      fill={STAGE_COLORS.primary}
      style={{ fontFamily: FONT_MONO }}
    >
      {`${stepIndex + 1} / ${totalSteps}`}
    </text>
    <text
      x={118}
      y={49}
      fontSize={24}
      fontWeight={700}
      fill={STAGE_COLORS.ink}
      style={{ fontFamily: FONT_SANS }}
    >
      {title}
    </text>
    {subtitle ? (
      <text
        x={118}
        y={74}
        fontSize={14}
        fill={STAGE_COLORS.muted}
        style={{ fontFamily: FONT_MONO }}
      >
        {subtitle}
      </text>
    ) : null}
  </g>
);
