import React from "react";
import RemotionStage from "../RemotionStage";
import { MessageJourneyComposition } from "./Composition";
import { DURATION, FPS, HEIGHT, STEPS, WIDTH } from "./scenes";

export default function MessageJourney(): React.JSX.Element {
  return (
    <RemotionStage
      mode="stepped"
      component={MessageJourneyComposition}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={DURATION}
      steps={STEPS}
      reducedMotionFrame={280}
      ariaLabel={{
        zh: "一条消息经过 Core 的完整路由与出站动画演示",
        en: "Animated walkthrough of a message passing through Core",
      }}
      caption={{
        zh: "点击任意步骤跳转对应阶段，可拖动进度条回看入站核对、唤醒与出站回执。",
        en: "Click any step to jump to that stage, or scrub the timeline to inspect inbound checks, wake-up, and outbound receipts.",
      }}
    />
  );
}
