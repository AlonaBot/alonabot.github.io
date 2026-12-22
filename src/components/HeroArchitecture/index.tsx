import React, { useEffect, useRef, useState } from "react";
import BrowserOnly from "@docusaurus/BrowserOnly";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { Player, type PlayerRef } from "@remotion/player";
import type { Lang } from "../RemotionStage/theme";
import { HeroArchitectureComposition } from "./Composition";
import {
  HERO_DURATION,
  HERO_FPS,
  HERO_HEIGHT,
  HERO_LABELS,
  HERO_SCENE_FRAMES,
  HERO_SCENES,
  HERO_WIDTH,
  type HeroSceneId,
} from "./data";
import styles from "./styles.module.css";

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

function TriggerIcon({ id }: { id: HeroSceneId }): React.JSX.Element {
  const paths: Record<HeroSceneId, React.JSX.Element> = {
    command: <path d="m7 8 4 4-4 4m5 0h5" />,
    wake: <path d="M13 3 5.5 13H12l-1 8 7.5-10H12l1-8Z" />,
    agent: (
      <>
        <path d="M12 3 19 6v6c0 4.2-2.8 7.1-7 8.5-4.2-1.4-7-4.3-7-8.5V6Z" />
        <path d="m9.5 12 1.8 1.8 3.4-3.6" />
      </>
    ),
    reload: (
      <>
        <path d="M19.5 11A7.5 7.5 0 0 0 6 6.8L4 9" />
        <path d="M4 4.5V9h4.5" />
        <path d="M4.5 13A7.5 7.5 0 0 0 18 17.2L20 15" />
        <path d="M20 19.5V15h-4.5" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[id]}
    </svg>
  );
}

export default function HeroArchitecture(): React.JSX.Element {
  const { i18n } = useDocusaurusContext();
  const lang: Lang = i18n.currentLocale === "en" ? "en" : "zh";
  const reducedMotion = usePrefersReducedMotion();

  const playerRef = useRef<PlayerRef | null>(null);
  const [mounted, setMounted] = useState(false);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);
  const [paused, setPaused] = useState(false);

  // 悬停或用户手动点击触发按钮后，暂缓自动推进，让用户从容观察当前剧本。
  const hoverRef = useRef(false);
  const manualHoldRef = useRef<number | null>(null);

  useEffect(() => {
    setPaused(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrame = ({ detail }: { detail: { frame: number } }) => {
      const f = detail.frame;
      const idx = Math.min(HERO_SCENES.length - 1, Math.floor(f / HERO_SCENE_FRAMES));
      const local = f - idx * HERO_SCENE_FRAMES;
      setSceneIndex(idx);
      setSceneProgress(local / HERO_SCENE_FRAMES);

      // 若处于悬停或手动触发锁定期，在当前幕尾帧循环当前幕而不自动跳下一幕
      const held = manualHoldRef.current;
      if ((hoverRef.current || held !== null) && local >= HERO_SCENE_FRAMES - 2) {
        const target = held !== null ? held : idx;
        player.seekTo(target * HERO_SCENE_FRAMES);
      }
    };

    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);

    player.addEventListener("frameupdate", onFrame);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    return () => {
      player.removeEventListener("frameupdate", onFrame);
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
    };
  }, [mounted]);

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  const triggerScene = (idx: number) => {
    const targetFrame = idx * HERO_SCENE_FRAMES;
    setSceneIndex(idx);
    setSceneProgress(0);
    manualHoldRef.current = idx;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    // 手动触发后允许该幕完整重播一次，8 秒后恢复自动循环
    holdTimerRef.current = setTimeout(() => {
      manualHoldRef.current = null;
    }, 8000);
    playerRef.current?.seekTo(targetFrame);
    playerRef.current?.play();
    setPaused(false);
  };

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    if (paused) {
      manualHoldRef.current = null;
      player.play();
      setPaused(false);
    } else {
      player.pause();
      setPaused(true);
    }
  };

  const activeScene = HERO_SCENES[sceneIndex] ?? HERO_SCENES[0];
  const aspectRatio = `${HERO_WIDTH} / ${HERO_HEIGHT}`;

  return (
    <figure
      className={styles.shell}
      aria-label={
        lang === "en"
          ? "Interactive circuit topology of AlonaBot Core and isolated component processes"
          : "AlonaBot Core 与组件进程隔离的交互式动态电路拓扑"
      }
      onMouseEnter={() => {
        hoverRef.current = true;
      }}
      onMouseLeave={() => {
        hoverRef.current = false;
      }}
    >
      {/* 顶部响应式遥测头栏（原生 HTML Flexbox，彻底杜绝中英文文字重叠） */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <span className={styles.badge} data-tone={activeScene.tone}>
            <span className={styles.badgeDot} aria-hidden="true" />
            {activeScene.badge[lang]}
          </span>
          <span className={styles.caption}>{activeScene.caption[lang]}</span>
        </div>
        <div className={styles.headerRight}>
          <span className={styles.metric} data-tone={activeScene.tone}>
            {activeScene.metric[lang]}
          </span>
          <button
            type="button"
            className={styles.playBtn}
            onClick={togglePlay}
            aria-label={paused ? HERO_LABELS.play[lang] : HERO_LABELS.pause[lang]}
            title={paused ? HERO_LABELS.play[lang] : HERO_LABELS.pause[lang]}
          >
            {paused ? (
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                <path d="M4 2.8v10.4L13 8 4 2.8Z" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
                <rect x="3.5" y="3" width="3" height="10" rx="0.8" />
                <rect x="9.5" y="3" width="3" height="10" rx="0.8" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* 中央 Remotion 高精动态电路画布 */}
      <div className={styles.canvasWrap}>
        <BrowserOnly fallback={<div className={styles.placeholder} style={{ aspectRatio }} />}>
          {() => (
            <MountSignal onMount={() => setMounted(true)}>
              <Player
                ref={playerRef}
                component={HeroArchitectureComposition}
                inputProps={{ lang }}
                durationInFrames={HERO_DURATION}
                fps={HERO_FPS}
                compositionWidth={HERO_WIDTH}
                compositionHeight={HERO_HEIGHT}
                initialFrame={reducedMotion ? 48 : 0}
                autoPlay={!reducedMotion}
                loop
                controls={false}
                showVolumeControls={false}
                clickToPlay={false}
                moveToBeginningWhenEnded={false}
                acknowledgeRemotionLicense
                style={{ width: "100%", aspectRatio, display: "block" }}
              />
            </MountSignal>
          )}
        </BrowserOnly>
      </div>

      {/* 底部 4 幕交互式触发按钮栏 */}
      <div className={styles.triggers} role="group" aria-label={lang === "en" ? "Trigger scenarios" : "触发演示场景"}>
        {HERO_SCENES.map((item, idx) => {
          const active = idx === sceneIndex;
          return (
            <button
              key={item.id}
              type="button"
              className={`${styles.triggerBtn} ${active ? styles.triggerActive : ""}`}
              data-tone={item.tone}
              aria-pressed={active}
              onClick={() => triggerScene(idx)}
            >
              <span className={styles.triggerContent}>
                <TriggerIcon id={item.id} />
                <span>{item.triggerLabel[lang]}</span>
              </span>
              <span
                className={styles.triggerProgress}
                style={{
                  transform: `scaleX(${active ? Math.max(0.06, sceneProgress) : 0})`,
                }}
              />
            </button>
          );
        })}
      </div>
    </figure>
  );
}
