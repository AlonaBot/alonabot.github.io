import React from "react";
import RemotionStage from "../RemotionStage";
import { WireProtocolFlowComposition } from "./Composition";
import { DURATION, FPS, HEIGHT, STEPS, WIDTH } from "./scenes";

export default function WireProtocolFlow(): React.JSX.Element {
  return (
    <RemotionStage
      mode="stepped"
      component={WireProtocolFlowComposition}
      width={WIDTH}
      height={HEIGHT}
      fps={FPS}
      durationInFrames={DURATION}
      steps={STEPS}
      reducedMotionFrame={120}
      ariaLabel={{
        zh: "组件协议 3.0 帧结构、握手与多路复用动画演示",
        en: "Animated walkthrough of Component Protocol 3.0 framing, handshake, and multiplexing",
      }}
      caption={{
        zh: "依次查看帧字节结构、协议 3.0 握手、双向多路复用与取消超时语义。",
        en: "Step through framing, Protocol 3.0 handshake, bidirectional multiplexing, and cancel/timeout semantics.",
      }}
    />
  );
}
