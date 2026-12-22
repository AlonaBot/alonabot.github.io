import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  BrandMarkGlyph,
  easeProgress,
  FONT_MONO,
  FONT_SANS,
  STAGE_COLORS,
  StageBackdrop,
  type Lang,
} from "../RemotionStage/theme";
import {
  HERO_HEIGHT,
  HERO_LABELS,
  HERO_SCENE_FRAMES,
  HERO_SCENES,
  HERO_WIDTH,
} from "./data";

interface Point {
  x: number;
  y: number;
}

// 精确节点几何坐标与端口焊点，轨道全部沿节点间留白通道布线，绝不穿越任何文字。
const NODES = {
  platforms: { x: 20, y: 26, w: 152, h: 82 },
  adapter: { x: 20, y: 184, w: 152, h: 92 },
  core: { x: 242, y: 78, w: 186, h: 164 },
  webui: { x: 242, y: 288, w: 186, h: 72 },
  pluginA: { x: 500, y: 22, w: 160, h: 92 },
  pluginB: { x: 500, y: 138, w: 160, h: 92 },
  agent: { x: 500, y: 254, w: 160, h: 92 },
} as const;

// 精确正交电路路径（起止点严格对齐各节点端口焊点）
const WIRES = {
  platToAdapter: [
    { x: 96, y: 108 },
    { x: 96, y: 184 },
  ],
  adapterToCore: [
    { x: 172, y: 230 },
    { x: 207, y: 230 },
    { x: 207, y: 160 },
    { x: 242, y: 160 },
  ],
  coreToPluginA: [
    { x: 428, y: 112 },
    { x: 464, y: 112 },
    { x: 464, y: 68 },
    { x: 500, y: 68 },
  ],
  coreToPluginB: [
    { x: 428, y: 160 },
    { x: 464, y: 160 },
    { x: 464, y: 184 },
    { x: 500, y: 184 },
  ],
  coreToAgent: [
    { x: 428, y: 208 },
    { x: 464, y: 208 },
    { x: 464, y: 300 },
    { x: 500, y: 300 },
  ],
  coreToWebUI: [
    { x: 335, y: 242 },
    { x: 335, y: 288 },
  ],
} as const;

function reversePts(pts: readonly Point[]): Point[] {
  return [...pts].reverse();
}

function concatPaths(...paths: readonly (readonly Point[])[]): Point[] {
  const out: Point[] = [];
  for (const seg of paths) {
    for (const p of seg) {
      const last = out[out.length - 1];
      if (!last || last.x !== p.x || last.y !== p.y) {
        out.push(p);
      }
    }
  }
  return out;
}

function segLengths(pts: readonly Point[]): { cum: number[]; total: number } {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cum.push(total);
  }
  return { cum, total };
}

function samplePolyline(pts: readonly Point[], t: number): Point {
  const clamped = Math.max(0, Math.min(1, t));
  const { cum, total } = segLengths(pts);
  if (total === 0) return pts[0];
  const dist = clamped * total;
  for (let i = 1; i < pts.length; i++) {
    if (dist <= cum[i] || i === pts.length - 1) {
      const segLen = cum[i] - cum[i - 1];
      const local = segLen > 0 ? (dist - cum[i - 1]) / segLen : 0;
      return {
        x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * local,
        y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * local,
      };
    }
  }
  return pts[pts.length - 1];
}

function polylineToD(pts: readonly Point[]): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
}

function polylineSliceD(pts: readonly Point[], t0: number, t1: number): string {
  const a = Math.max(0, Math.min(1, t0));
  const b = Math.max(a, Math.min(1, t1));
  if (b - a < 0.002) return "";
  const { cum, total } = segLengths(pts);
  if (total === 0) return "";
  const d0 = a * total;
  const d1 = b * total;
  const out: Point[] = [samplePolyline(pts, a)];
  for (let i = 1; i < pts.length - 1; i++) {
    if (cum[i] > d0 && cum[i] < d1) {
      out.push(pts[i]);
    }
  }
  out.push(samplePolyline(pts, b));
  return polylineToD(out);
}

interface PacketSpec {
  path: readonly Point[];
  progress: number;
  label: string;
  color: string;
  soft: string;
  ink?: string;
}

const PacketComet: React.FC<PacketSpec> = ({ path, progress, label, color, soft, ink }) => {
  if (progress <= 0 || progress >= 1) return null;
  const head = samplePolyline(path, progress);
  const trailD = polylineSliceD(path, Math.max(0, progress - 0.22), progress);
  const pillOpacity = interpolate(progress, [0.04, 0.14, 0.86, 0.96], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const pillW = Math.max(54, label.length * 6.8 + 16);
  // 防止胶囊贴到左右边缘裁剪
  const clampedX = Math.max(pillW / 2 + 8, Math.min(HERO_WIDTH - pillW / 2 - 8, head.x));
  const pillY = head.y < 42 ? head.y + 12 : head.y - 26;

  return (
    <g>
      {trailD ? (
        <path
          d={trailD}
          fill="none"
          stroke={color}
          strokeWidth={3.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#hero-circuit-glow)"
          opacity={0.92}
        />
      ) : null}
      <circle cx={head.x} cy={head.y} r={9.5} fill={soft} />
      <circle cx={head.x} cy={head.y} r={4.4} fill={color} />
      <g opacity={pillOpacity} transform={`translate(${clampedX - pillW / 2} ${pillY})`}>
        <rect
          width={pillW}
          height={20}
          rx={10}
          fill={color}
          stroke={STAGE_COLORS.bg}
          strokeWidth={1.5}
        />
        <text
          x={pillW / 2}
          y={13.5}
          textAnchor="middle"
          fontSize={9.8}
          fontWeight={700}
          fill={ink ?? "#ffffff"}
          style={{ fontFamily: FONT_MONO }}
        >
          {label}
        </text>
      </g>
    </g>
  );
};

const PortPin: React.FC<{ x: number; y: number; active: boolean; color: string }> = ({
  x,
  y,
  active,
  color,
}) => (
  <circle
    cx={x}
    cy={y}
    r={active ? 4 : 3.2}
    fill={active ? color : STAGE_COLORS.surface}
    stroke={active ? color : STAGE_COLORS.line}
    strokeWidth={1.6}
  />
);

const ImpactRipple: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  triggerFrame: number;
  local: number;
  color: string;
}> = ({ x, y, w, h, rx, triggerFrame, local, color }) => {
  const dt = local - triggerFrame;
  if (dt < 0 || dt > 30) return null;
  const p = dt / 30;
  const expand = p * 14;
  const opacity = (1 - p) * 0.65;
  return (
    <rect
      x={x - expand}
      y={y - expand}
      width={w + expand * 2}
      height={h + expand * 2}
      rx={rx + expand * 0.6}
      fill="none"
      stroke={color}
      strokeWidth={2 * (1 - p * 0.6)}
      opacity={opacity}
    />
  );
};

const RamMeter: React.FC<{
  x: number;
  y: number;
  w: number;
  ratio: number;
  mbText: string;
  color: string;
}> = ({ x, y, w, ratio, mbText, color }) => {
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <g>
      <rect x={x} y={y} width={w} height={5} rx={2.5} fill={STAGE_COLORS.bgSubtle} stroke={STAGE_COLORS.line} strokeWidth={0.8} />
      {clamped > 0.01 ? (
        <rect x={x} y={y} width={w * clamped} height={5} rx={2.5} fill={color} />
      ) : null}
      <text
        x={x + w}
        y={y - 5}
        textAnchor="end"
        fontSize={9.5}
        fontWeight={650}
        fill={clamped > 0.01 ? color : STAGE_COLORS.muted}
        style={{ fontFamily: FONT_MONO }}
      >
        {mbText}
      </text>
    </g>
  );
};

export const HeroArchitectureComposition: React.FC<{ lang: Lang }> = ({ lang }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sceneIndex = Math.min(
    HERO_SCENES.length - 1,
    Math.floor(frame / HERO_SCENE_FRAMES),
  );
  const scene = HERO_SCENES[sceneIndex];
  const local = frame - scene.start;

  const isCmd = scene.id === "command";
  const isWake = scene.id === "wake";
  const isAgent = scene.id === "agent";
  const isReload = scene.id === "reload";

  // 弹性冲击缩放 helper
  const nodeBump = (trigger: number) => {
    if (local < trigger) return 1;
    const s = spring({
      frame: local - trigger,
      fps,
      config: { damping: 14, stiffness: 220, mass: 0.65 },
    });
    const env = interpolate(local - trigger, [0, 10, 26], [1, 1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    return 1 + 0.032 * Math.sin(s * Math.PI) * env;
  };

  // === 计算当前幕的活跃数据包列表 ===
  const packets: PacketSpec[] = [];

  if (isCmd) {
    // 1. Platform -> Adapter -> Core
    if (local >= 4 && local <= 36) {
      packets.push({
        path: concatPaths(WIRES.platToAdapter, WIRES.adapterToCore),
        progress: easeProgress(local, 4, 36),
        label: "CMD /todo",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
    // 2. Core -> Plugin A
    if (local >= 42 && local <= 70) {
      packets.push({
        path: WIRES.coreToPluginA,
        progress: easeProgress(local, 42, 70),
        label: "EXEC todo",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
    // 3. Plugin A -> Core -> Adapter -> Platform
    if (local >= 76 && local <= 114) {
      packets.push({
        path: concatPaths(
          reversePts(WIRES.coreToPluginA),
          reversePts(WIRES.adapterToCore),
          reversePts(WIRES.platToAdapter),
        ),
        progress: easeProgress(local, 76, 114),
        label: "REPLY 200",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
  } else if (isWake) {
    // 1. Adapter -> Core
    if (local >= 6 && local <= 34) {
      packets.push({
        path: WIRES.adapterToCore,
        progress: easeProgress(local, 6, 34),
        label: "EVENT msg",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
    // 2. Core -> Plugin B (SPAWN)
    if (local >= 38 && local <= 62) {
      packets.push({
        path: WIRES.coreToPluginB,
        progress: easeProgress(local, 38, 62),
        label: "SPAWN",
        color: STAGE_COLORS.secondary,
        soft: STAGE_COLORS.secondarySoft,
      });
    }
    // 3. Plugin B -> Core -> Adapter (REPLY)
    if (local >= 84 && local <= 114) {
      packets.push({
        path: concatPaths(reversePts(WIRES.coreToPluginB), reversePts(WIRES.adapterToCore)),
        progress: easeProgress(local, 84, 114),
        label: "REPLY 200",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
  } else if (isAgent) {
    // 1. Platform -> Adapter -> Core -> Agent
    if (local >= 4 && local <= 34) {
      packets.push({
        path: concatPaths(WIRES.platToAdapter, WIRES.adapterToCore, WIRES.coreToAgent),
        progress: easeProgress(local, 4, 34),
        label: "TURN",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
    // 2. Agent -> Core (TOOL exec)
    if (local >= 36 && local <= 54) {
      packets.push({
        path: reversePts(WIRES.coreToAgent),
        progress: easeProgress(local, 36, 54),
        label: "TOOL exec",
        color: STAGE_COLORS.secondary,
        soft: STAGE_COLORS.secondarySoft,
      });
    }
    // 3. Core -> WebUI (CONFIRM)
    if (local >= 54 && local <= 72) {
      packets.push({
        path: WIRES.coreToWebUI,
        progress: easeProgress(local, 54, 72),
        label: "CONFIRM",
        color: STAGE_COLORS.secondary,
        soft: STAGE_COLORS.secondarySoft,
      });
    }
    // 4. WebUI -> Core -> Agent (ALLOW)
    if (local >= 76 && local <= 96) {
      packets.push({
        path: concatPaths(reversePts(WIRES.coreToWebUI), WIRES.coreToAgent),
        progress: easeProgress(local, 76, 96),
        label: "ALLOW ✓",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
    // 5. Agent -> Core -> Adapter (STREAM)
    if (local >= 96 && local <= 116) {
      packets.push({
        path: concatPaths(reversePts(WIRES.coreToAgent), reversePts(WIRES.adapterToCore)),
        progress: easeProgress(local, 96, 116),
        label: "STREAM",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
  } else if (isReload) {
    // 1. Core -> Plugin A (SWAP gen #4)
    if (local >= 22 && local <= 54) {
      packets.push({
        path: WIRES.coreToPluginA,
        progress: easeProgress(local, 22, 54),
        label: "SWAP #4",
        color: STAGE_COLORS.primary,
        soft: STAGE_COLORS.primarySoft,
        ink: STAGE_COLORS.primaryInk,
      });
    }
    // 2. Plugin A -> Core (READY #4)
    if (local >= 64 && local <= 92) {
      packets.push({
        path: reversePts(WIRES.coreToPluginA),
        progress: easeProgress(local, 64, 92),
        label: "GEN #4 OK",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
    // 3. 并发背景流：证明热重载期间 Agent 与 Adapter 全程不断流
    if (local >= 10 && local <= 62) {
      packets.push({
        path: concatPaths(WIRES.adapterToCore, WIRES.coreToAgent),
        progress: easeProgress(local, 10, 62),
        label: "PING",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
    if (local >= 64 && local <= 114) {
      packets.push({
        path: concatPaths(reversePts(WIRES.coreToAgent), reversePts(WIRES.adapterToCore)),
        progress: easeProgress(local, 64, 114),
        label: "PONG 200",
        color: STAGE_COLORS.success,
        soft: STAGE_COLORS.successSoft,
      });
    }
  }

  // === 各节点实时遥测状态 ===
  // Plugin B 内存与唤醒状态
  const wakeRatio = isWake
    ? interpolate(local, [56, 78], [0, 0.74], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;
  const pluginBMb = Math.round(wakeRatio * 19); // 0 -> 14 MB
  const pluginBWaking = isWake && local >= 52 && local < 74;
  const pluginBActive = isWake && local >= 74;

  // Plugin A 代次与重载状态
  const pluginADraining = isReload && local >= 6 && local < 54;
  const pluginAGen4 = isReload && local >= 54;
  const pluginAActive = (isCmd && local >= 66 && local <= 90) || pluginAGen4;
  const pluginAMb = pluginADraining ? 6 : 12;

  // Agent 与 WebUI 状态
  const agentActive =
    (isAgent && local >= 28 && local <= 104) || (isReload && local >= 48 && local <= 86);
  const agentWaiting = isAgent && local >= 50 && local < 92;
  const webuiConfirming = isAgent && local >= 68 && local <= 104;
  const webuiApproved = isAgent && local >= 74;

  // Core 内部状态胶囊文案
  const corePill = isCmd
    ? local >= 32 && local <= 76
      ? "AUTH ✓ · 1.8ms"
      : "ROUTER · READY"
    : isWake
      ? local >= 32 && local <= 80
        ? "WAKER · SPAWN"
        : "POOL · 1 SLEEP"
      : isAgent
        ? local >= 50 && local < 84
          ? "POLICY · CONFIRM"
          : local >= 84
            ? "POLICY · ALLOW ✓"
            : "AGENT · DISPATCH"
        : local < 54
          ? "PREPARE gen #4"
          : "COMMIT gen #4 ✓";

  const corePillTone =
    (isWake && local >= 32 && local <= 80) || (isAgent && local >= 50 && local < 84)
      ? STAGE_COLORS.secondary
      : (isReload && local >= 54) || (isAgent && local >= 84)
        ? STAGE_COLORS.success
        : STAGE_COLORS.primary;
  const corePillSoft =
    (isWake && local >= 32 && local <= 80) || (isAgent && local >= 50 && local < 84)
      ? STAGE_COLORS.secondarySoft
      : (isReload && local >= 54) || (isAgent && local >= 84)
        ? STAGE_COLORS.successSoft
        : STAGE_COLORS.primarySoft;

  const coreScale =
    isCmd
      ? nodeBump(36)
      : isWake
        ? nodeBump(34)
        : isAgent
          ? nodeBump(54)
          : nodeBump(64);
  const pluginAScale = isCmd ? nodeBump(70) : isReload ? nodeBump(54) : 1;
  const pluginBScale = isWake ? nodeBump(62) : 1;
  const agentScale = isAgent ? nodeBump(34) : 1;
  const webuiScale = isAgent ? nodeBump(72) : 1;

  const coreHexRot = (frame * 0.45) % 360;

  // 轨道激活高亮
  const wirePlatAdapterActive = isCmd || (isAgent && local <= 40);
  const wireAdapterCoreActive = true;
  const wireCorePluginAActive = isCmd || isReload;
  const wireCorePluginBActive = isWake;
  const wireCoreAgentActive = isAgent || isReload;
  const wireCoreWebUIActive = isAgent && local >= 52;

  const wireStroke = (active: boolean, tone: "primary" | "secondary" | "success" = "primary") =>
    active
      ? tone === "secondary"
        ? STAGE_COLORS.secondary
        : tone === "success"
          ? STAGE_COLORS.success
          : STAGE_COLORS.primary
      : STAGE_COLORS.line;

  const centerTransform = (box: { x: number; y: number; w: number; h: number }, scale: number) => {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    return `translate(${cx} ${cy}) scale(${scale.toFixed(4)}) translate(${-cx} ${-cy})`;
  };

  return (
    <AbsoluteFill style={{ background: STAGE_COLORS.bg }}>
      <svg
        viewBox={`0 0 ${HERO_WIDTH} ${HERO_HEIGHT}`}
        width="100%"
        height="100%"
        style={{ fontFamily: FONT_SANS }}
      >
        <defs>
          <filter id="hero-circuit-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <StageBackdrop idPrefix="hero-circuit" width={HERO_WIDTH} height={HERO_HEIGHT} />

        {/* === 电路基础轨道层 === */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d={polylineToD(WIRES.platToAdapter)}
            stroke={wireStroke(wirePlatAdapterActive)}
            strokeWidth={wirePlatAdapterActive ? 2.1 : 1.5}
            opacity={wirePlatAdapterActive ? 0.85 : 0.65}
          />
          <path
            d={polylineToD(WIRES.adapterToCore)}
            stroke={wireStroke(wireAdapterCoreActive, isReload ? "success" : "primary")}
            strokeWidth={2.1}
            opacity={0.85}
          />
          <path
            d={polylineToD(WIRES.coreToPluginA)}
            stroke={wireStroke(wireCorePluginAActive, pluginAGen4 ? "success" : "primary")}
            strokeWidth={wireCorePluginAActive ? 2.1 : 1.5}
            opacity={wireCorePluginAActive ? 0.88 : 0.6}
          />
          <path
            d={polylineToD(WIRES.coreToPluginB)}
            stroke={wireStroke(wireCorePluginBActive, pluginBActive ? "success" : "secondary")}
            strokeWidth={wireCorePluginBActive ? 2.1 : 1.5}
            strokeDasharray={pluginBActive || pluginBWaking ? undefined : "5 5"}
            opacity={wireCorePluginBActive ? 0.9 : 0.55}
          />
          <path
            d={polylineToD(WIRES.coreToAgent)}
            stroke={wireStroke(wireCoreAgentActive, isReload ? "success" : "primary")}
            strokeWidth={wireCoreAgentActive ? 2.1 : 1.5}
            opacity={wireCoreAgentActive ? 0.88 : 0.6}
          />
          <path
            d={polylineToD(WIRES.coreToWebUI)}
            stroke={wireStroke(wireCoreWebUIActive, webuiApproved ? "success" : "secondary")}
            strokeWidth={wireCoreWebUIActive ? 2.1 : 1.5}
            strokeDasharray={wireCoreWebUIActive ? undefined : "4 4"}
            opacity={wireCoreWebUIActive ? 0.9 : 0.55}
          />
        </g>

        {/* === 冲击波涟漪层 === */}
        {isCmd ? (
          <>
            <ImpactRipple {...NODES.core} rx={16} triggerFrame={36} local={local} color={STAGE_COLORS.primary} />
            <ImpactRipple {...NODES.pluginA} rx={12} triggerFrame={70} local={local} color={STAGE_COLORS.primary} />
            <ImpactRipple {...NODES.platforms} rx={12} triggerFrame={112} local={local} color={STAGE_COLORS.success} />
          </>
        ) : null}
        {isWake ? (
          <>
            <ImpactRipple {...NODES.pluginB} rx={12} triggerFrame={60} local={local} color={STAGE_COLORS.secondary} />
            <ImpactRipple {...NODES.pluginB} rx={12} triggerFrame={74} local={local} color={STAGE_COLORS.success} />
          </>
        ) : null}
        {isAgent ? (
          <>
            <ImpactRipple {...NODES.core} rx={16} triggerFrame={54} local={local} color={STAGE_COLORS.secondary} />
            <ImpactRipple {...NODES.webui} rx={12} triggerFrame={72} local={local} color={STAGE_COLORS.success} />
          </>
        ) : null}
        {isReload ? (
          <>
            <ImpactRipple {...NODES.pluginA} rx={12} triggerFrame={8} local={local} color={STAGE_COLORS.danger} />
            <ImpactRipple {...NODES.pluginA} rx={12} triggerFrame={54} local={local} color={STAGE_COLORS.success} />
          </>
        ) : null}

        {/* === 节点 1：Platforms === */}
        <g>
          <rect
            x={NODES.platforms.x}
            y={NODES.platforms.y}
            width={NODES.platforms.w}
            height={NODES.platforms.h}
            rx={12}
            fill={STAGE_COLORS.surface}
            stroke={wirePlatAdapterActive ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={wirePlatAdapterActive ? 1.6 : 1.3}
          />
          <circle
            cx={NODES.platforms.x + 16}
            cy={NODES.platforms.y + 22}
            r={3.5}
            fill={isCmd && local >= 106 ? STAGE_COLORS.success : STAGE_COLORS.primary}
          />
          <text
            x={NODES.platforms.x + 27}
            y={NODES.platforms.y + 26.5}
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.platforms[lang]}
          </text>
          <text
            x={NODES.platforms.x + 14}
            y={NODES.platforms.y + 50}
            fontSize={10.2}
            fill={STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {HERO_LABELS.platformSub[lang]}
          </text>
          <text
            x={NODES.platforms.x + 14}
            y={NODES.platforms.y + 68}
            fontSize={9.5}
            fill={STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {isCmd && local >= 108 ? "● RX REPLY 200" : "WS / Webhook"}
          </text>
        </g>

        {/* === 节点 2：Adapter === */}
        <g>
          <rect
            x={NODES.adapter.x}
            y={NODES.adapter.y}
            width={NODES.adapter.w}
            height={NODES.adapter.h}
            rx={12}
            fill={STAGE_COLORS.surface}
            stroke={STAGE_COLORS.primary}
            strokeWidth={1.6}
          />
          <circle cx={NODES.adapter.x + 16} cy={NODES.adapter.y + 22} r={3.5} fill={STAGE_COLORS.success} />
          <text
            x={NODES.adapter.x + 27}
            y={NODES.adapter.y + 26.5}
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.adapter[lang]}
          </text>
          <text
            x={NODES.adapter.x + 14}
            y={NODES.adapter.y + 49}
            fontSize={10.2}
            fill={STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {HERO_LABELS.adapterSub[lang]}
          </text>
          <RamMeter
            x={NODES.adapter.x + 14}
            y={NODES.adapter.y + 73}
            w={NODES.adapter.w - 28}
            ratio={0.38}
            mbText="9 MB · PID #102"
            color={STAGE_COLORS.primary}
          />
        </g>

        {/* === 节点 3：核心 Core Hub === */}
        <g transform={centerTransform(NODES.core, coreScale)}>
          <rect
            x={NODES.core.x}
            y={NODES.core.y}
            width={NODES.core.w}
            height={NODES.core.h}
            rx={16}
            fill={STAGE_COLORS.surfaceElevated}
            stroke={corePillTone}
            strokeWidth={2.2}
          />
          {/* 顶部微发光状态条 */}
          <rect
            x={NODES.core.x + 24}
            y={NODES.core.y + 1.5}
            width={NODES.core.w - 48}
            height={2.5}
            rx={1.5}
            fill={corePillTone}
            opacity={0.75}
          />
          <g transform={`translate(335 124) rotate(${(coreHexRot * 0.15).toFixed(1)}) translate(-335 -124)`}>
            <BrandMarkGlyph x={315} y={104} size={40} />
          </g>
          <text
            x={335}
            y={166}
            textAnchor="middle"
            fontSize={18}
            fontWeight={800}
            fill={STAGE_COLORS.ink}
          >
            Core
          </text>
          <text
            x={335}
            y={186}
            textAnchor="middle"
            fontSize={10.8}
            fill={STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {HERO_LABELS.coreSub[lang]}
          </text>
          {/* 内部实时状态胶囊 */}
          <rect
            x={NODES.core.x + 18}
            y={NODES.core.y + 124}
            width={NODES.core.w - 36}
            height={24}
            rx={12}
            fill={corePillSoft}
            stroke={corePillTone}
            strokeWidth={1}
          />
          <text
            x={335}
            y={NODES.core.y + 140}
            textAnchor="middle"
            fontSize={10.5}
            fontWeight={700}
            fill={corePillTone}
            style={{ fontFamily: FONT_MONO }}
          >
            {corePill}
          </text>
        </g>

        {/* === 节点 4：Plugin A（含代次切换） === */}
        <g transform={centerTransform(NODES.pluginA, pluginAScale)}>
          <rect
            x={NODES.pluginA.x}
            y={NODES.pluginA.y}
            width={NODES.pluginA.w}
            height={NODES.pluginA.h}
            rx={12}
            fill={
              pluginADraining
                ? STAGE_COLORS.dangerSoft
                : pluginAActive
                  ? pluginAGen4
                    ? STAGE_COLORS.successSoft
                    : STAGE_COLORS.primarySoft
                  : STAGE_COLORS.surface
            }
            stroke={
              pluginADraining
                ? STAGE_COLORS.danger
                : pluginAActive
                  ? pluginAGen4
                    ? STAGE_COLORS.success
                    : STAGE_COLORS.primary
                  : STAGE_COLORS.line
            }
            strokeWidth={pluginADraining || pluginAActive ? 2 : 1.3}
          />
          <circle
            cx={NODES.pluginA.x + 15}
            cy={NODES.pluginA.y + 21}
            r={3.5}
            fill={pluginADraining ? STAGE_COLORS.danger : STAGE_COLORS.success}
          />
          <text
            x={NODES.pluginA.x + 25}
            y={NODES.pluginA.y + 25.5}
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.pluginA[lang]}
          </text>
          {/* 代次标签 */}
          <rect
            x={NODES.pluginA.x + NODES.pluginA.w - 56}
            y={NODES.pluginA.y + 11}
            width={44}
            height={18}
            rx={9}
            fill={pluginAGen4 ? STAGE_COLORS.successSoft : STAGE_COLORS.bgSubtle}
            stroke={pluginAGen4 ? STAGE_COLORS.success : STAGE_COLORS.line}
            strokeWidth={1}
          />
          <text
            x={NODES.pluginA.x + NODES.pluginA.w - 34}
            y={NODES.pluginA.y + 23.5}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={700}
            fill={pluginAGen4 ? STAGE_COLORS.success : STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {pluginAGen4 ? "gen #4" : "gen #3"}
          </text>
          <text
            x={NODES.pluginA.x + 14}
            y={NODES.pluginA.y + 47}
            fontSize={10.2}
            fontWeight={650}
            fill={pluginADraining ? STAGE_COLORS.danger : STAGE_COLORS.success}
            style={{ fontFamily: FONT_MONO }}
          >
            {pluginADraining
              ? `● ${HERO_LABELS.draining[lang]}`
              : `● ${HERO_LABELS.active[lang]}`}
          </text>
          <RamMeter
            x={NODES.pluginA.x + 14}
            y={NODES.pluginA.y + 73}
            w={NODES.pluginA.w - 28}
            ratio={pluginADraining ? 0.25 : 0.56}
            mbText={`${pluginAMb} MB`}
            color={pluginADraining ? STAGE_COLORS.danger : STAGE_COLORS.success}
          />
        </g>

        {/* === 节点 5：Plugin B（休眠 0 MB → 唤醒 14 MB） === */}
        <g transform={centerTransform(NODES.pluginB, pluginBScale)}>
          <rect
            x={NODES.pluginB.x}
            y={NODES.pluginB.y}
            width={NODES.pluginB.w}
            height={NODES.pluginB.h}
            rx={12}
            fill={
              pluginBActive
                ? STAGE_COLORS.successSoft
                : pluginBWaking
                  ? STAGE_COLORS.secondarySoft
                  : STAGE_COLORS.surface
            }
            stroke={
              pluginBActive
                ? STAGE_COLORS.success
                : pluginBWaking
                  ? STAGE_COLORS.secondary
                  : STAGE_COLORS.line
            }
            strokeWidth={pluginBActive || pluginBWaking ? 2 : 1.3}
            strokeDasharray={pluginBActive || pluginBWaking ? undefined : "5 4"}
          />
          <circle
            cx={NODES.pluginB.x + 15}
            cy={NODES.pluginB.y + 21}
            r={3.5}
            fill={
              pluginBActive
                ? STAGE_COLORS.success
                : pluginBWaking
                  ? STAGE_COLORS.secondary
                  : STAGE_COLORS.muted
            }
          />
          <text
            x={NODES.pluginB.x + 25}
            y={NODES.pluginB.y + 25.5}
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.pluginB[lang]}
          </text>
          <text
            x={NODES.pluginB.x + 14}
            y={NODES.pluginB.y + 47}
            fontSize={10.2}
            fontWeight={650}
            fill={
              pluginBActive
                ? STAGE_COLORS.success
                : pluginBWaking
                  ? STAGE_COLORS.secondary
                  : STAGE_COLORS.muted
            }
            style={{ fontFamily: FONT_MONO }}
          >
            {pluginBActive
              ? `● ${HERO_LABELS.active[lang]}`
              : pluginBWaking
                ? `◐ ${HERO_LABELS.waking[lang]}…`
                : `○ ${HERO_LABELS.sleep[lang]} zZ`}
          </text>
          <RamMeter
            x={NODES.pluginB.x + 14}
            y={NODES.pluginB.y + 73}
            w={NODES.pluginB.w - 28}
            ratio={wakeRatio}
            mbText={`${pluginBMb} MB`}
            color={pluginBActive ? STAGE_COLORS.success : STAGE_COLORS.secondary}
          />
        </g>

        {/* === 节点 6：Agent 进程 === */}
        <g transform={centerTransform(NODES.agent, agentScale)}>
          <rect
            x={NODES.agent.x}
            y={NODES.agent.y}
            width={NODES.agent.w}
            height={NODES.agent.h}
            rx={12}
            fill={
              agentWaiting
                ? STAGE_COLORS.secondarySoft
                : agentActive
                  ? isReload
                    ? STAGE_COLORS.successSoft
                    : STAGE_COLORS.primarySoft
                  : STAGE_COLORS.surface
            }
            stroke={
              agentWaiting
                ? STAGE_COLORS.secondary
                : agentActive
                  ? isReload
                    ? STAGE_COLORS.success
                    : STAGE_COLORS.primary
                  : STAGE_COLORS.line
            }
            strokeWidth={agentActive || agentWaiting ? 2 : 1.3}
          />
          <circle
            cx={NODES.agent.x + 15}
            cy={NODES.agent.y + 21}
            r={3.5}
            fill={agentWaiting ? STAGE_COLORS.secondary : STAGE_COLORS.success}
          />
          <text
            x={NODES.agent.x + 25}
            y={NODES.agent.y + 25.5}
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.agent[lang]}
          </text>
          <text
            x={NODES.agent.x + 14}
            y={NODES.agent.y + 47}
            fontSize={10.2}
            fontWeight={650}
            fill={
              agentWaiting
                ? STAGE_COLORS.secondary
                : isReload
                  ? STAGE_COLORS.success
                  : STAGE_COLORS.muted
            }
            style={{ fontFamily: FONT_MONO }}
          >
            {agentWaiting
              ? "◐ AWAIT CONFIRM"
              : isReload
                ? `● ${HERO_LABELS.isolated[lang]}`
                : "LLM · Tools · MCP"}
          </text>
          <RamMeter
            x={NODES.agent.x + 14}
            y={NODES.agent.y + 73}
            w={NODES.agent.w - 28}
            ratio={0.62}
            mbText="18 MB"
            color={agentWaiting ? STAGE_COLORS.secondary : STAGE_COLORS.primary}
          />
        </g>

        {/* === 节点 7：WebUI 控制台 === */}
        <g transform={centerTransform(NODES.webui, webuiScale)}>
          <rect
            x={NODES.webui.x}
            y={NODES.webui.y}
            width={NODES.webui.w}
            height={NODES.webui.h}
            rx={12}
            fill={
              webuiApproved
                ? STAGE_COLORS.successSoft
                : webuiConfirming
                  ? STAGE_COLORS.secondarySoft
                  : STAGE_COLORS.surface
            }
            stroke={
              webuiApproved
                ? STAGE_COLORS.success
                : webuiConfirming
                  ? STAGE_COLORS.secondary
                  : STAGE_COLORS.line
            }
            strokeWidth={webuiConfirming || webuiApproved ? 2 : 1.3}
          />
          <text
            x={335}
            y={NODES.webui.y + 26}
            textAnchor="middle"
            fontSize={13.5}
            fontWeight={700}
            fill={STAGE_COLORS.ink}
          >
            {HERO_LABELS.webui[lang]}
          </text>
          {webuiConfirming ? (
            <g>
              <rect
                x={NODES.webui.x + 34}
                y={NODES.webui.y + 38}
                width={NODES.webui.w - 68}
                height={24}
                rx={7}
                fill={webuiApproved ? STAGE_COLORS.success : STAGE_COLORS.secondary}
              />
              <text
                x={335}
                y={NODES.webui.y + 54}
                textAnchor="middle"
                fontSize={10.8}
                fontWeight={700}
                fill="#ffffff"
                style={{ fontFamily: FONT_MONO }}
              >
                {webuiApproved ? HERO_LABELS.approveBtn[lang] : "REVIEW TOOL…"}
              </text>
            </g>
          ) : (
            <text
              x={335}
              y={NODES.webui.y + 52}
              textAnchor="middle"
              fontSize={10.5}
              fill={STAGE_COLORS.muted}
              style={{ fontFamily: FONT_MONO }}
            >
              Admin API · SSE · Audit
            </text>
          )}
        </g>

        {/* === PCB 端口焊点层 === */}
        <PortPin x={96} y={108} active={wirePlatAdapterActive} color={STAGE_COLORS.primary} />
        <PortPin x={96} y={184} active={wirePlatAdapterActive} color={STAGE_COLORS.primary} />
        <PortPin x={172} y={230} active={wireAdapterCoreActive} color={isReload ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={242} y={160} active={wireAdapterCoreActive} color={isReload ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={428} y={112} active={wireCorePluginAActive} color={pluginAGen4 ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={500} y={68} active={wireCorePluginAActive} color={pluginAGen4 ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={428} y={160} active={wireCorePluginBActive} color={pluginBActive ? STAGE_COLORS.success : STAGE_COLORS.secondary} />
        <PortPin x={500} y={184} active={wireCorePluginBActive} color={pluginBActive ? STAGE_COLORS.success : STAGE_COLORS.secondary} />
        <PortPin x={428} y={208} active={wireCoreAgentActive} color={isReload ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={500} y={300} active={wireCoreAgentActive} color={isReload ? STAGE_COLORS.success : STAGE_COLORS.primary} />
        <PortPin x={335} y={242} active={wireCoreWebUIActive} color={webuiApproved ? STAGE_COLORS.success : STAGE_COLORS.secondary} />
        <PortPin x={335} y={288} active={wireCoreWebUIActive} color={webuiApproved ? STAGE_COLORS.success : STAGE_COLORS.secondary} />

        {/* === 发光协议帧胶囊层（最顶层，沿精确轨道滑行） === */}
        {packets.map((pkt, idx) => (
          <PacketComet key={`${scene.id}-${idx}-${pkt.label}`} {...pkt} />
        ))}
      </svg>
    </AbsoluteFill>
  );
};
