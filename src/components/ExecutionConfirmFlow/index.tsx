import React from "react";
import RemotionStage from "../RemotionStage";
import { ExecutionConfirmFlowComposition } from "./Composition";
import { DURATION, FPS, HEIGHT, STEPS, WIDTH } from "./scenes";

export default function ExecutionConfirmFlow(): React.JSX.Element {
  return (
    <RemotionStage
      mode="stepped"
      component={ExecutionConfirmFlowComposition}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={DURATION}
      steps={STEPS}
      reducedMotionFrame={210}
      ariaLabel={{
        zh: "Agent 对话轮次、工具确认审批与执行记录落盘动画演示",
        en: "Animated walkthrough of Agent turns, tool confirmation approval, and execution persistence",
      }}
      caption={{
        zh: "点击步骤查看 Agent 轮次执行、工具策略确认/作废与分级保留落盘的完整闭环。",
        en: "Click any step to inspect Agent turn execution, tool confirmation/voiding, and tiered retention.",
      }}
    />
  );
}
