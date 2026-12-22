import React, { useEffect, useMemo, useRef, useState } from "react";
import BrowserOnly from "@docusaurus/BrowserOnly";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { Player, type PlayerRef } from "@remotion/player";
import type { Lang, LocalizedText } from "./theme";
import styles from "./styles.module.css";

export interface StageStep {
  id: string;
  durationInFrames: number;
  title: LocalizedText;
  detail: LocalizedText;
  owner?: string;
}

export interface RemotionStageProps {
  mode: "ambient" | "stepped";
  component: React.ComponentType<{ lang: Lang }>;
  width: number;
  height: number;
  fps?: number;
  durationInFrames: number;
  ariaLabel: LocalizedText;
  caption?: LocalizedText;
  steps?: StageStep[];
  reducedMotionFrame?: number;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

const MountSignal: React.FC<{ onMount: () => void; children: React.ReactNode }> = ({
  onMount,
  children,
}) => {
  useEffect(onMount, [onMount]);
  return <>{children}</>;
};

export function computeStepStarts(steps: readonly { durationInFrames: number }[]): number[] {
  return steps.reduce<number[]>((acc, step, index) => {
    acc.push(index === 0 ? 0 : acc[index - 1] + steps[index - 1].durationInFrames);
    return acc;
  }, []);
}

export function computeTotalDuration(steps: readonly { durationInFrames: number }[]): number {
  return steps.reduce((sum, step) => sum + step.durationInFrames, 0);
}

export function stepIndexAt(starts: readonly number[], frame: number): number {
  for (let i = starts.length - 1; i >= 0; i--) {
    if (frame >= starts[i]) return i;
  }
  return 0;
}

export default function RemotionStage({
  mode,
  component,
  width,
  height,
  fps = 30,
  durationInFrames,
  ariaLabel,
  caption,
  steps,
  reducedMotionFrame = 0,
}: RemotionStageProps): React.JSX.Element {
  const { i18n } = useDocusaurusContext();
  const lang: Lang = i18n.currentLocale === "en" ? "en" : "zh";
  const playerRef = useRef<PlayerRef | null>(null);
  const [mounted, setMounted] = useState(false);
  const [current, setCurrent] = useState(0);
  const reducedMotion = usePrefersReducedMotion();

  const starts = useMemo(() => (steps ? computeStepStarts(steps) : []), [steps]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !steps || steps.length === 0) return;
    const onFrame = ({ detail }: { detail: { frame: number } }) => {
      setCurrent(stepIndexAt(starts, detail.frame));
    };
    player.addEventListener("frameupdate", onFrame);
    return () => player.removeEventListener("frameupdate", onFrame);
  }, [mounted, starts, steps]);

  const jumpTo = (index: number) => {
    if (!steps) return;
    setCurrent(index);
    playerRef.current?.seekTo(starts[index] ?? 0);
    playerRef.current?.play();
  };

  const isAmbient = mode === "ambient";
  const aspectRatio = `${width} / ${height}`;

  return (
    <figure
      className={isAmbient ? styles.ambientWrap : styles.stageWrap}
      aria-label={ariaLabel[lang]}
    >
      <div className={styles.stageGrid}>
        <div
          className={`${styles.playerFrame} ${isAmbient ? styles.ambientFrame : ""}`}
        >
          <BrowserOnly
            fallback={
              <div className={styles.placeholder} style={{ aspectRatio }} />
            }
          >
            {() => (
              <MountSignal onMount={() => setMounted(true)}>
                <Player
                  ref={playerRef}
                  component={component}
                  inputProps={{ lang }}
                  durationInFrames={durationInFrames}
                  fps={fps}
                  compositionWidth={width}
                  compositionHeight={height}
                  initialFrame={reducedMotion ? reducedMotionFrame : 0}
                  autoPlay={isAmbient && !reducedMotion}
                  loop={isAmbient}
                  controls={!isAmbient}
                  showVolumeControls={false}
                  clickToPlay
                  moveToBeginningWhenEnded={false}
                  acknowledgeRemotionLicense
                  style={{ width: "100%", aspectRatio, display: "block" }}
                />
              </MountSignal>
            )}
          </BrowserOnly>
        </div>

        {!isAmbient && steps && steps.length > 0 ? (
          <ol className={styles.steps}>
            {steps.map((step, index) => (
              <li
                key={step.id}
                className={index === current ? styles.active : undefined}
                aria-current={index === current ? "step" : undefined}
              >
                <button type="button" onClick={() => jumpTo(index)}>
                  <span className={styles.titleRow}>
                    <span className={styles.title}>{step.title[lang]}</span>
                    {step.owner ? (
                      <code className={styles.owner}>{step.owner}</code>
                    ) : null}
                  </span>
                </button>
                <p>{step.detail[lang]}</p>
              </li>
            ))}
          </ol>
        ) : null}
      </div>

      {caption ? <figcaption className={styles.caption}>{caption[lang]}</figcaption> : null}
    </figure>
  );
}
