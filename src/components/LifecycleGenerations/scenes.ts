import { computeStepStarts, computeTotalDuration, stepIndexAt, type StageStep } from "../RemotionStage";

export const FPS = 30;
export const WIDTH = 1280;
export const HEIGHT = 680;

export const STEPS: StageStep[] = [
  {
    id: "hot-config",
    durationInFrames: 90,
    title: { zh: "热更新配置：原地推进修订号（Revision）", en: "Hot config: advance Revision in place" },
    detail: {
      zh: "仅修改标记为 hot 的配置项时，不重启进程、不新建代次。SDK 执行 OnConfigChanged 校验通过后发布新配置快照，配置修订号 rev 递增；在途 Handler 继续使用进入时的旧快照。",
      en: "When only hot fields change, the process stays running and no new Generation is created. After OnConfigChanged succeeds, the new snapshot publishes with the next Revision while in-flight Handlers keep their original snapshot.",
    },
    owner: "Revision rev #3 → #4",
  },
  {
    id: "candidate",
    durationInFrames: 95,
    title: { zh: "更新或重启配置：复制受管库准备候选代次", en: "Update or restart config: clone managed DB for Candidate" },
    detail: {
      zh: "更新程序包或修改非热更字段时，Core 写入 Journal、停止旧代次并复制受管数据库。候选代次（Gen #2）在副本上依次运行配置加载、迁移、OnStart 与路由登记。",
      en: "For binary upgrades or restart-required config, Core writes a Journal entry, stops Gen #1, and clones the managed SQLite DB. Candidate Gen #2 runs config load, migrations, OnStart, and route registration against the clone.",
    },
    owner: "Prepare · Journal",
  },
  {
    id: "commit-or-rollback",
    durationInFrames: 95,
    title: { zh: "提交切换或提交前自动回退", en: "Commit switch or automatic rollback before commit" },
    detail: {
      zh: "准备通过后 Core 提交 Gen #2 为 Active 并进入 OnReady / OnActivated，旧代次保留以备手动 rollback；若准备阶段失败，直接丢弃候选副本，秒级恢复 Gen #1 与原数据库零污染。",
      en: "Once prepared, Core commits Gen #2 as Active and runs OnReady / OnActivated while keeping Gen #1 for manual rollback. Any failure before commit discards the clone and restores Gen #1 untouched.",
    },
    owner: "Commit / Rollback",
  },
  {
    id: "hibernate",
    durationInFrames: 90,
    title: { zh: "空闲休眠与休眠水合（Suspended Hydration）", en: "Idle hibernation and Suspended Hydration" },
    detail: {
      zh: "空闲超时的可休眠插件依次执行 OnSleep → OnStop 退出释放内存；但已提交的路由快照、动态操作目录与定时任务仍由 Core 保留，甚至 Core 重启后也保持 SUSPENDED。",
      en: "Idle sleep-capable plugins run OnSleep then OnStop to free memory, while Core retains their committed route snapshot, operation catalog, and timers—even across Core restarts (Suspended Hydration).",
    },
    owner: "SUSPENDED · Hydration",
  },
  {
    id: "wake",
    durationInFrames: 90,
    title: { zh: "请求抵达时按需唤醒原代次", en: "On-demand wake of the committed Generation" },
    detail: {
      zh: "命令、RPC、工具或定时任务到达时，Waker 复用现有数据库拉起 Gen #2（跳过迁移）、等待 ACTIVATED，再复核代次与权限无变化后投递业务调用。",
      en: "When a command, RPC, tool, or scheduled job arrives, Waker restarts Gen #2 on its existing database (skipping migrations), waits for ACTIVATED, re-checks generation and permissions, and dispatches the call.",
    },
    owner: "Waker · Re-check",
  },
];

export const STEP_STARTS = computeStepStarts(STEPS);
export const DURATION = computeTotalDuration(STEPS);
export const stepAt = (frame: number) => stepIndexAt(STEP_STARTS, frame);
