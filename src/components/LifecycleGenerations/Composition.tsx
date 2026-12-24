import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import {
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

export const LifecycleGenerationsComposition: React.FC<{ lang: Lang }> = ({ lang }) => {
  const frame = useCurrentFrame();
  const index = stepAt(frame);
  const step = STEPS[index];
  const local = frame - STEP_STARTS[index];
  const p = easeProgress(local, 8, step.durationInFrames - 16);

  const isHot = index === 0;
  const isCandidate = index === 1;
  const isCommit = index === 2;
  const isHibernate = index === 3;
  const isWake = index === 4;

  const zh = lang === "zh";

  // 卡片高亮状态
  const gen1Active = isHot || (isCandidate && p < 0.35);
  const gen2Visible = index >= 1;
  const gen2Active = (isCommit && p > 0.35) || (isWake && p > 0.45);
  const gen2Sleeping = isHibernate && p > 0.45;
  const gen2Waking = isWake && p > 0.12 && p <= 0.45;

  const cloneProgress = isCandidate ? easeProgress(local, 14, 52) : index > 1 ? 1 : 0;
  const wakeDotX = isWake ? 210 + easeProgress(local, 10, 56) * 530 : null;

  return (
    <AbsoluteFill style={{ background: STAGE_COLORS.bg }}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height="100%"
        style={{ fontFamily: FONT_SANS }}
      >
        <StageBackdrop idPrefix="life-gen" width={WIDTH} height={HEIGHT} />

        <StageHeader
          stepIndex={index}
          totalSteps={STEPS.length}
          title={step.title[lang]}
          subtitle={step.owner}
          opacity={index === 0 ? 1 : fadeIn(local, 0, 10)}
        />

        {/* 左侧：Core 控制器 & 路由快照 / Journal */}
        <g>
          <rect
            x={48}
            y={124}
            width={280}
            height={480}
            rx={16}
            fill={STAGE_COLORS.bgSubtle}
            stroke={STAGE_COLORS.line}
            strokeWidth={1.5}
          />
          <text x={72} y={160} fontSize={18} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "Core 状态与调度" : "Core state & lifecycle"}
          </text>

          {/* 生效配置修订号卡片 */}
          <rect
            x={72}
            y={184}
            width={232}
            height={112}
            rx={12}
            fill={isHot ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={isHot ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isHot ? 2.2 : 1.4}
          />
          <text x={90} y={214} fontSize={14} fontWeight={650} fill={STAGE_COLORS.ink}>
            {zh ? "生效配置修订号" : "Active config Revision"}
          </text>
          <text
            x={90}
            y={244}
            fontSize={22}
            fontWeight={750}
            fill={STAGE_COLORS.primary}
            style={{ fontFamily: FONT_MONO }}
          >
            {isHot && p < 0.5 ? "rev #3" : "rev #4"}
          </text>
          <text x={90} y={274} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {isHot
              ? zh
                ? "hot 字段原地生效，不换代次"
                : "Hot fields apply in place"
              : zh
                ? "独立于程序代次"
                : "Independent of Generation"}
          </text>

          {/* Journal 卡片 */}
          <rect
            x={72}
            y={316}
            width={232}
            height={112}
            rx={12}
            fill={isCandidate || isCommit ? STAGE_COLORS.secondarySoft : STAGE_COLORS.surface}
            stroke={isCandidate || isCommit ? STAGE_COLORS.secondary : STAGE_COLORS.line}
            strokeWidth={isCandidate || isCommit ? 2.2 : 1.4}
          />
          <text x={90} y={346} fontSize={14} fontWeight={650} fill={STAGE_COLORS.ink}>
            Journal (state.sqlite)
          </text>
          <text x={90} y={376} fontSize={13} fill={STAGE_COLORS.secondary} style={{ fontFamily: FONT_MONO }}>
            {isCandidate
              ? "PREPARING gen_2"
              : isCommit
                ? "COMMITTED gen_2"
                : "IDLE / CLEAN"}
          </text>
          <text x={90} y={404} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "崩溃后按日志清理或恢复" : "Crash recovery & cleanup"}
          </text>

          {/* 路由快照与 Waker 卡片 */}
          <rect
            x={72}
            y={448}
            width={232}
            height={128}
            rx={12}
            fill={isHibernate || isWake ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={isHibernate || isWake ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isHibernate || isWake ? 2.2 : 1.4}
          />
          <text x={90} y={478} fontSize={14} fontWeight={650} fill={STAGE_COLORS.ink}>
            {zh ? "路由快照 · Waker" : "Route snapshot · Waker"}
          </text>
          <text x={90} y={508} fontSize={13} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
            {isHibernate
              ? "SUSPENDED (hydrated)"
              : isWake
                ? "WAKING → ACTIVE"
                : "READY"}
          </text>
          <text x={90} y={536} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "休眠期间继续监听命令与定时" : "Keeps routes & timers while asleep"}
          </text>
        </g>

        {/* 中部：Gen #1 卡片 */}
        <g>
          <rect
            x={384}
            y={144}
            width={340}
            height={210}
            rx={16}
            fill={gen1Active ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={gen1Active ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={gen1Active ? 2.4 : 1.4}
            opacity={index >= 3 ? 0.55 : 1}
          />
          <text x={410} y={180} fontSize={zh ? 18 : 16.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "代次 Gen #1（原版本）" : "Gen #1 (Previous)"}
          </text>
          <rect
            x={608}
            y={158}
            width={94}
            height={26}
            rx={13}
            fill={gen1Active ? STAGE_COLORS.successSoft : STAGE_COLORS.bgSubtle}
          />
          <text
            x={655}
            y={176}
            textAnchor="middle"
            fontSize={12}
            fontWeight={650}
            fill={gen1Active ? STAGE_COLORS.success : STAGE_COLORS.muted}
            style={{ fontFamily: FONT_MONO }}
          >
            {gen1Active ? "ACTIVE" : "RETAINED"}
          </text>
          <rect x={410} y={206} width={288} height={54} rx={10} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} />
          <text x={428} y={238} fontSize={14} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
            v1.0.0 · init_cfg · {isHot && p >= 0.5 ? "rev #4" : "rev #3"}
          </text>
          <rect x={410} y={274} width={288} height={56} rx={10} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} />
          <text x={428} y={307} fontSize={14} fill={STAGE_COLORS.muted} style={{ fontFamily: FONT_MONO }}>
            plugins/todo/gen_1/data.sqlite
          </text>
        </g>

        {/* 数据库复制连接线 */}
        {gen2Visible ? (
          <g>
            <path
              d="M 724 302 H 796"
              fill="none"
              stroke={STAGE_COLORS.secondary}
              strokeWidth={2.4}
              strokeDasharray="6 4"
            />
            <text
              x={760}
              y={290}
              textAnchor="middle"
              fontSize={12}
              fontWeight={650}
              fill={STAGE_COLORS.secondary}
              style={{ fontFamily: FONT_MONO }}
            >
              {zh ? "复制副本" : "clone"}
            </text>
            {isCandidate ? (
              <circle
                cx={724 + cloneProgress * 72}
                cy={302}
                r={7}
                fill={STAGE_COLORS.secondary}
              />
            ) : null}
          </g>
        ) : null}

        {/* 右侧：Gen #2 候选 / 生效 / 休眠 / 唤醒 */}
        {gen2Visible ? (
          <g opacity={fadeIn(local, 0, 14)}>
            <rect
              x={796}
              y={144}
              width={432}
              height={320}
              rx={16}
              fill={
                gen2Active
                  ? STAGE_COLORS.primarySoft
                  : gen2Waking
                    ? STAGE_COLORS.secondarySoft
                    : STAGE_COLORS.surface
              }
              stroke={
                gen2Active
                  ? STAGE_COLORS.primary
                  : gen2Waking || isCandidate
                    ? STAGE_COLORS.secondary
                    : STAGE_COLORS.line
              }
              strokeWidth={gen2Active || isCandidate || gen2Waking ? 2.4 : 1.5}
              strokeDasharray={gen2Sleeping ? "7 5" : undefined}
            />
            <text x={822} y={180} fontSize={zh ? 18 : 16.5} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "代次 Gen #2（新版本）" : "Gen #2 (New)"}
            </text>
            <rect
              x={1082}
              y={158}
              width={122}
              height={26}
              rx={13}
              fill={
                gen2Active
                  ? STAGE_COLORS.successSoft
                  : gen2Sleeping
                    ? STAGE_COLORS.bgSubtle
                    : STAGE_COLORS.secondarySoft
              }
            />
            <text
              x={1143}
              y={176}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fill={
                gen2Active
                  ? STAGE_COLORS.success
                  : gen2Sleeping
                    ? STAGE_COLORS.muted
                    : STAGE_COLORS.secondary
              }
              style={{ fontFamily: FONT_MONO }}
            >
              {isCandidate
                ? "CANDIDATE"
                : gen2Sleeping
                  ? "SUSPENDED"
                  : gen2Waking
                    ? "WAKING…"
                    : "ACTIVE"}
            </text>

            {/* 阶段进度条 */}
            {(["Prepare", "Commit", "Activate"] as const).map((phase, idx) => {
              const done =
                (isCandidate && idx === 0 && p > 0.3) ||
                (isCommit && (idx === 0 || (idx === 1 && p > 0.25) || (idx === 2 && p > 0.6))) ||
                isHibernate ||
                (isWake && (idx < 2 || p > 0.45));
              return (
                <g key={phase} transform={`translate(${822 + idx * 130} 206)`}>
                  <rect
                    width={118}
                    height={38}
                    rx={8}
                    fill={done ? STAGE_COLORS.primarySoft : STAGE_COLORS.bgSubtle}
                    stroke={done ? STAGE_COLORS.primary : STAGE_COLORS.line}
                    strokeWidth={1.4}
                  />
                  <text
                    x={59}
                    y={24}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={650}
                    fill={done ? STAGE_COLORS.primary : STAGE_COLORS.muted}
                    style={{ fontFamily: FONT_MONO }}
                  >
                    {phase}
                  </text>
                </g>
              );
            })}

            {/* 进程与数据库状态 */}
            <rect x={822} y={266} width={380} height={68} rx={10} fill={STAGE_COLORS.surface} stroke={STAGE_COLORS.line} />
            <text x={840} y={295} fontSize={zh ? 14 : 12.2} fontWeight={650} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
              {gen2Sleeping
                ? zh
                  ? "进程已退出（内存 0 MB）"
                  : "Process exited (0 MB RAM)"
                : isWake
                  ? zh
                    ? "跳过迁移 → OnStart → OnReady → OnActivated"
                    : "Skip migrate → Start → Ready → Active"
                  : "OnConfigLoad → Migrate → OnStart → Register"}
            </text>
            <text x={840} y={320} fontSize={12.5} fill={STAGE_COLORS.muted} style={{ fontFamily: FONT_MONO }}>
              plugins/todo/gen_2/data.sqlite
            </text>

            {/* 提交前失败保护提示 */}
            <rect
              x={822}
              y={354}
              width={380}
              height={84}
              rx={10}
              fill={isCommit ? STAGE_COLORS.bgSubtle : STAGE_COLORS.surface}
              stroke={isCommit ? STAGE_COLORS.secondary : STAGE_COLORS.line}
              strokeDasharray="5 4"
            />
            <text x={840} y={384} fontSize={zh ? 13.5 : 12.2} fontWeight={650} fill={STAGE_COLORS.ink}>
              {isCommit
                ? zh
                  ? "安全网：提交前任一步失败 → 丢弃副本并秒回 Gen #1"
                  : "Pre-commit error discards clone & keeps Gen #1"
                : isHibernate
                  ? zh
                    ? "退出前依次执行 OnSleep → OnStop"
                    : "Runs OnSleep → OnStop before process exit"
                  : zh
                    ? "保留上一代次，随时可 alonabot plugin rollback"
                    : "Previous generation retained for rollback"}
            </text>
            <text x={840} y={414} fontSize={zh ? 12.5 : 11.8} fill={STAGE_COLORS.muted}>
              {zh
                ? "仅保护受管 SQLite；plugin_data/ 自管文件不随代次回滚"
                : "Managed SQLite only; plugin_data/ is unmanaged"}
            </text>
          </g>
        ) : null}

        {/* 底部热更新在途说明（Step 0） */}
        {isHot ? (
          <g opacity={1}>
            <rect
              x={384}
              y={394}
              width={844}
              height={130}
              rx={14}
              fill={STAGE_COLORS.surface}
              stroke={STAGE_COLORS.line}
              strokeWidth={1.4}
            />
            <text x={412} y={430} fontSize={16} fontWeight={700} fill={STAGE_COLORS.ink}>
              {zh ? "热更新并发语义" : "Hot-reload concurrency semantics"}
            </text>
            <text x={412} y={462} fontSize={14} fill={STAGE_COLORS.muted}>
              {zh
                ? "• 在途 Handler A（rev #3）继续使用进入时的配置快照，不受中途变更撕裂。"
                : "• In-flight Handler A keeps its entry snapshot (rev #3) with no torn reads."}
            </text>
            <text x={412} y={492} fontSize={14} fill={STAGE_COLORS.primary} fontWeight={600}>
              {zh
                ? "• OnConfigChanged 返回 nil 后，新进入的 Handler B 立即读取 rev #4。"
                : "• Once OnConfigChanged succeeds, new Handler B immediately sees rev #4."}
            </text>
          </g>
        ) : null}

        {/* 唤醒脉冲 */}
        {wakeDotX !== null ? (
          <g>
            <path d="M 304 512 H 980 V 464" fill="none" stroke={STAGE_COLORS.primary} strokeWidth={2.5} />
            <circle cx={Math.min(wakeDotX, 980)} cy={512} r={14} fill={STAGE_COLORS.primarySoft} />
            <circle cx={Math.min(wakeDotX, 980)} cy={512} r={7} fill={STAGE_COLORS.primary} />
          </g>
        ) : null}
      </svg>
    </AbsoluteFill>
  );
};
