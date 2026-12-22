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

export const ExecutionConfirmFlowComposition: React.FC<{ lang: Lang }> = ({ lang }) => {
  const frame = useCurrentFrame();
  const index = stepAt(frame);
  const step = STEPS[index];
  const local = frame - STEP_STARTS[index];
  const p = easeProgress(local, 8, step.durationInFrames - 14);
  const zh = lang === "zh";

  const isStart = index === 0;
  const isPolicy = index === 1;
  const isConfirm = index === 2;
  const isRecord = index === 3;

  return (
    <AbsoluteFill style={{ background: STAGE_COLORS.bg }}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        height="100%"
        style={{ fontFamily: FONT_SANS }}
      >
        <StageBackdrop idPrefix="exec-confirm" width={WIDTH} height={HEIGHT} />

        <StageHeader
          stepIndex={index}
          totalSteps={STEPS.length}
          title={step.title[lang]}
          subtitle={step.owner}
          opacity={index === 0 ? 1 : fadeIn(local, 0, 10)}
        />

        {/* 上排 4 个主要参与者卡片 */}
        {/* 1. 触发源 */}
        <g>
          <rect
            x={48}
            y={136}
            width={236}
            height={146}
            rx={14}
            fill={isStart ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={isStart ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isStart ? 2.2 : 1.4}
          />
          <text x={72} y={172} fontSize={16.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "用户 / 插件触发" : "User / Plugin trigger"}
          </text>
          <text x={72} y={202} fontSize={13} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
            agent.RunTurn()
          </text>
          <text x={72} y={230} fontSize={12.5} fill={STAGE_COLORS.muted} style={{ fontFamily: FONT_MONO }}>
            trace_id: tr_4a8c
          </text>
          <text x={72} y={254} fontSize={12.5} fill={STAGE_COLORS.muted} style={{ fontFamily: FONT_MONO }}>
            run_id: run_71f2
          </text>
        </g>

        {/* 2. Agent 进程 */}
        <g>
          <rect
            x={338}
            y={136}
            width={260}
            height={146}
            rx={14}
            fill={isStart || isPolicy ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={isStart || isPolicy ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isStart || isPolicy ? 2.2 : 1.4}
          />
          <text x={362} y={172} fontSize={16.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "Agent 进程" : "Agent process"}
          </text>
          <text x={362} y={204} fontSize={13} fill={STAGE_COLORS.muted}>
            {isStart
              ? zh
                ? "排队 → 进入模型与工具循环"
                : "Queued → Model & tool loop"
              : isPolicy
                ? zh
                  ? "请求调用：mcp/files/write"
                  : "Calls: mcp/files/write"
                : isConfirm
                  ? zh
                    ? "等待确认结果…"
                    : "Paused for approval…"
                  : zh
                    ? "上报执行记录与 Token 用量"
                    : "Reports execution & tokens"}
          </text>
          <rect
            x={362}
            y={224}
            width={212}
            height={36}
            rx={8}
            fill={STAGE_COLORS.surface}
            stroke={STAGE_COLORS.line}
          />
          <text x={468} y={247} textAnchor="middle" fontSize={12.5} fontWeight={650} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
            {isStart
              ? "status: running"
              : isPolicy
                ? "effect: Write"
                : isConfirm
                  ? p < 0.65
                    ? "status: awaiting_confirm"
                    : "status: resumed"
                  : "status: completed"}
          </text>
        </g>

        {/* 3. Core 治理与策略中心 */}
        <g>
          <rect
            x={652}
            y={136}
            width={284}
            height={146}
            rx={14}
            fill={isPolicy || isConfirm ? STAGE_COLORS.secondarySoft : STAGE_COLORS.surfaceElevated}
            stroke={isPolicy || isConfirm ? STAGE_COLORS.secondary : STAGE_COLORS.primary}
            strokeWidth={2}
          />
          <BrandMarkGlyph x={672} y={152} size={24} />
          <text x={706} y={171} fontSize={zh ? 16.5 : 15} fontWeight={750} fill={STAGE_COLORS.ink}>
            {zh ? "Core 执行与策略治理" : "Core policy & governance"}
          </text>
          <text x={674} y={204} fontSize={13} fill={STAGE_COLORS.secondary} style={{ fontFamily: FONT_MONO }}>
            {isPolicy
              ? "policy = confirm"
              : isConfirm
                ? "pending_confirm #88"
                : "internal service guard"}
          </text>
          <text x={674} y={232} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "• 实时任务登记与取消" : "• Live task tracking & cancel"}
          </text>
          <text x={674} y={256} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "• 内部服务仅限授权组件" : "• Internal services isolated"}
          </text>
        </g>

        {/* 4. WebUI / 可信审批人 */}
        <g>
          <rect
            x={990}
            y={136}
            width={242}
            height={146}
            rx={14}
            fill={isConfirm ? STAGE_COLORS.primarySoft : STAGE_COLORS.surface}
            stroke={isConfirm ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isConfirm ? 2.2 : 1.4}
          />
          <text x={1014} y={172} fontSize={16.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "可信用户 / WebUI" : "Trusted actor / WebUI"}
          </text>
          <text x={1014} y={204} fontSize={13} fill={STAGE_COLORS.muted}>
            {isConfirm
              ? zh
                ? "核对摘要：Write report.md"
                : "Review: Write report.md"
              : zh
                ? "查看实时任务与用量统计"
                : "Inspect tasks & usage"}
          </text>
          {isConfirm ? (
            <g>
              <rect x={1014} y={224} width={92} height={34} rx={8} fill={STAGE_COLORS.success} />
              <text x={1060} y={246} textAnchor="middle" fontSize={13} fontWeight={700} fill="#ffffff">
                {zh ? "批准" : "Approve"}
              </text>
              <rect x={1118} y={224} width={92} height={34} rx={8} fill={STAGE_COLORS.bgSubtle} stroke={STAGE_COLORS.line} />
              <text x={1164} y={246} textAnchor="middle" fontSize={13} fontWeight={600} fill={STAGE_COLORS.muted}>
                {zh ? "拒绝/作废" : "Deny/Void"}
              </text>
            </g>
          ) : (
            <text x={1014} y={244} fontSize={12.5} fill={STAGE_COLORS.primary} style={{ fontFamily: FONT_MONO }}>
              /api/v2/execution/*
            </text>
          )}
        </g>

        {/* 上排连接线与流动光点 */}
        <g fill="none" stroke={STAGE_COLORS.line} strokeWidth={2}>
          <line x1={284} y1={209} x2={338} y2={209} stroke={isStart ? STAGE_COLORS.primary : STAGE_COLORS.line} />
          <line x1={598} y1={209} x2={652} y2={209} stroke={isPolicy || isConfirm ? STAGE_COLORS.secondary : STAGE_COLORS.line} />
          <line x1={936} y1={209} x2={990} y2={209} stroke={isConfirm ? STAGE_COLORS.primary : STAGE_COLORS.line} />
        </g>
        {isStart ? (
          <circle cx={284 + p * 54} cy={209} r={7} fill={STAGE_COLORS.primary} />
        ) : null}
        {isPolicy ? (
          <circle cx={598 + p * 54} cy={209} r={7} fill={STAGE_COLORS.secondary} />
        ) : null}
        {isConfirm ? (
          <circle
            cx={p < 0.5 ? 936 + p * 2 * 54 : 990 - (p - 0.5) * 2 * 54}
            cy={209}
            r={7}
            fill={p < 0.5 ? STAGE_COLORS.primary : STAGE_COLORS.success}
          />
        ) : null}

        {/* 下排详情板：根据步骤展示对应机制 */}
        <rect
          x={48}
          y={334}
          width={1184}
          height={272}
          rx={16}
          fill={STAGE_COLORS.surface}
          stroke={STAGE_COLORS.line}
          strokeWidth={1.5}
        />

        {/* 下排三栏：策略矩阵 / 确认状态机 / trace.sqlite 分级保留 */}
        {/* 栏 1 */}
        <g opacity={isPolicy || isStart ? 1 : 0.62}>
          <rect
            x={76}
            y={364}
            width={356}
            height={212}
            rx={12}
            fill={isPolicy ? STAGE_COLORS.primarySoft : STAGE_COLORS.bgSubtle}
            stroke={isPolicy ? STAGE_COLORS.primary : STAGE_COLORS.line}
            strokeWidth={isPolicy ? 1.8 : 1.2}
          />
          <text x={100} y={398} fontSize={15.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "1. 操作策略键三态" : "1. Tool Operation Key policy"}
          </text>
          <text x={100} y={432} fontSize={13.5} fill={STAGE_COLORS.success} style={{ fontFamily: FONT_MONO }}>
            allow   → {zh ? "直接执行" : "run immediately"}
          </text>
          <text x={100} y={466} fontSize={13.5} fill={STAGE_COLORS.secondary} style={{ fontFamily: FONT_MONO }}>
            confirm → {zh ? "挂起等待人工核准" : "pause for human approval"}
          </text>
          <text x={100} y={500} fontSize={13.5} fill={STAGE_COLORS.danger} style={{ fontFamily: FONT_MONO }}>
            deny    → {zh ? "返回 PERMISSION_DENIED" : "return PERMISSION_DENIED"}
          </text>
          <text x={100} y={542} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "后台无交互任务遇 confirm 自动拒绝" : "Background jobs cannot confirm → denied"}
          </text>
        </g>

        {/* 栏 2 */}
        <g opacity={isConfirm ? 1 : 0.62}>
          <rect
            x={462}
            y={364}
            width={356}
            height={212}
            rx={12}
            fill={isConfirm ? STAGE_COLORS.secondarySoft : STAGE_COLORS.bgSubtle}
            stroke={isConfirm ? STAGE_COLORS.secondary : STAGE_COLORS.line}
            strokeWidth={isConfirm ? 1.8 : 1.2}
          />
          <text x={486} y={398} fontSize={15.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "2. 确认审批与作废（Void）" : "2. Approval & automatic void"}
          </text>
          <text x={486} y={434} fontSize={13.5} fill={STAGE_COLORS.ink}>
            {zh ? "• 聊天内交互或 WebUI 面板审批" : "• Approve in chat or WebUI task view"}
          </text>
          <text x={486} y={468} fontSize={13.5} fill={STAGE_COLORS.ink}>
            {zh ? "• 轮次取消/超时 → 触发 confirm.void" : "• Turn cancel/timeout → confirm.void"}
          </text>
          <text x={486} y={502} fontSize={13.5} fill={STAGE_COLORS.ink}>
            {zh ? "• 已作废请求无法被迟到点击放行" : "• Voided prompts reject late clicks"}
          </text>
          <text x={486} y={542} fontSize={zh ? 12.5 : 11.4} fill={STAGE_COLORS.muted}>
            {zh ? "支持 /api/v2/execution/confirmations/{id}" : "Admin API: /api/v2/execution/confirmations/{id}"}
          </text>
        </g>

        {/* 栏 3 */}
        <g opacity={isRecord ? 1 : 0.62}>
          <rect
            x={848}
            y={364}
            width={356}
            height={212}
            rx={12}
            fill={isRecord ? STAGE_COLORS.successSoft : STAGE_COLORS.bgSubtle}
            stroke={isRecord ? STAGE_COLORS.success : STAGE_COLORS.line}
            strokeWidth={isRecord ? 1.8 : 1.2}
          />
          <text x={872} y={398} fontSize={15.5} fontWeight={700} fill={STAGE_COLORS.ink}>
            {zh ? "3. trace.sqlite 分级保留" : "3. trace.sqlite tiered retention"}
          </text>
          <text x={872} y={432} fontSize={13} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
            {zh ? "正文 body    → 最短保留天数" : "body_max_age_days    → shortest"}
          </text>
          <text x={872} y={466} fontSize={13} fill={STAGE_COLORS.ink} style={{ fontFamily: FONT_MONO }}>
            {zh ? "预览 preview → 中等保留天数" : "preview_max_age_days → medium"}
          </text>
          <text x={872} y={500} fontSize={13} fill={STAGE_COLORS.success} style={{ fontFamily: FONT_MONO }}>
            {zh ? "用量 usage   → 长期留存可查" : "usage summaries      → long-term"}
          </text>
          <text x={872} y={542} fontSize={12.5} fill={STAGE_COLORS.muted}>
            {zh ? "本人可查用量；完整追踪限管理员" : "Self usage query; full traces admin-only"}
          </text>
        </g>
      </svg>
    </AbsoluteFill>
  );
};
