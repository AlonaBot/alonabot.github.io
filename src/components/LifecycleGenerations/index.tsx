import React from "react";
import RemotionStage from "../RemotionStage";
import { LifecycleGenerationsComposition } from "./Composition";
import { DURATION, FPS, HEIGHT, STEPS, WIDTH } from "./scenes";

export default function LifecycleGenerations(): React.JSX.Element {
  return (
    <RemotionStage
      mode="stepped"
      component={LifecycleGenerationsComposition}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={DURATION}
      steps={STEPS}
      reducedMotionFrame={140}
      ariaLabel={{
        zh: "热更新配置修订号、候选代次切换与休眠唤醒动画演示",
        en: "Animated walkthrough of hot config revisions, candidate generations, and idle hibernation",
      }}
      caption={{
        zh: "点击步骤对比「热更新修订号」与「候选代次切换」，并查看休眠水合唤醒过程。",
        en: "Click each step to compare in-place config revisions with candidate generation switches and suspended hydration.",
      }}
    />
  );
}
