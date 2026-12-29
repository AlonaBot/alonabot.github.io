import { useState, type ReactNode } from "react";
import Link from "@docusaurus/Link";
import Translate, { translate } from "@docusaurus/Translate";
import { useBaseUrlUtils } from "@docusaurus/useBaseUrl";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import Layout from "@theme/Layout";
import HeroArchitecture from "@site/src/components/HeroArchitecture";
import styles from "./index.module.css";

type CapabilityId = "isolation" | "modular" | "sleep" | "develop" | "reload" | "manage";
type TrackId = "deploy" | "develop" | "internals" | "store";

/** 与官方 Brand / Social Card 一致的几何矢量艺术字标与三片模块化六边形 Logo。 */
function BrandWordmark(): ReactNode {
  const petal =
    "M 33.90 6.60 L 50.32 16.08 Q 54.95 18.75 54.95 24.10 L 54.95 43.06 L 44.56 37.06 L 44.56 26.23 Q 44.56 24.75 43.28 24.01 L 33.90 18.60 Z";
  return (
    <h1 className={styles.brandHeading}>
      <span className={styles.srOnly}>AlonaBot</span>
      <svg
        className={styles.brandLockupSvg}
        viewBox="0 0 264 64"
        role="img"
        aria-label="AlonaBot"
        fill="none"
      >
        <g>
          <path d={petal} fill="#22B8CF" />
          <path d={petal} fill="var(--alona-wordmark-base)" transform="rotate(120 32 32)" />
          <path d={petal} fill="#FF8A2B" transform="rotate(240 32 32)" />
        </g>
        <g transform="translate(76 16) scale(1.16)" fill="var(--alona-wordmark-base)" fillRule="evenodd">
          <g transform="translate(1)">
            <path transform="translate(0)" d="M0 24L11 1H17L27 24H21L14 8L6 24ZM9 21L11 17H16L18 21Z" />
            <path transform="translate(28)" d="M0 3L5 0V24H0Z" />
            <path transform="translate(36)" d="M9 5L18 10V20L9 25L0 20V10ZM9 10L5 12.3V17.7L9 20L13 17.7V12.3Z" />
            <path transform="translate(57)" d="M0 24V6H5V8Q7 5.5 11 5.5Q18 5.5 18 13V24H13V14Q13 10 9 10Q5 10 5 14V24Z" />
            <path transform="translate(78)" d="M18 6V24H13V22Q11 24.5 8 24.5C-3 24.5 -3 5.5 8 5.5Q11 5.5 13 8V6ZM9 10C3.5 10 3.5 20 9 20C15 20 15 10 9 10Z" />
            <g fill="var(--alona-wordmark-accent)">
              <path transform="translate(100)" d="M0 1H13L19 5V10L16 12L20 15V20L14 24H0ZM5 6V10H12L14 9V7L12 6ZM5 15V19H13L15 18V16L13 15Z" />
              <path transform="translate(123)" d="M9 5L18 10V20L9 25L0 20V10ZM9 10L5 12.3V17.7L9 20L13 17.7V12.3Z" />
              <path transform="translate(143)" d="M3 4L8 1V6H16L14 11H8V17L11 19H16L14 24H9L3 20V11H0V6H3Z" />
            </g>
          </g>
        </g>
      </svg>
    </h1>
  );
}

function CapabilityIcon({ id }: { id: CapabilityId }): ReactNode {
  const paths: Record<CapabilityId, ReactNode> = {
    isolation: (
      <>
        <path d="M12 3 19 6v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6Z" />
        <path d="m9.2 12 2 2 3.8-4" />
      </>
    ),
    modular: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <path d="M17.5 14v7M14 17.5h7" />
      </>
    ),
    sleep: <path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5Z" />,
    develop: <path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14" />,
    reload: (
      <>
        <path d="M20 11a8 8 0 0 0-14.6-4.5L3 9" />
        <path d="M3 4v5h5" />
        <path d="M4 13a8 8 0 0 0 14.6 4.5L21 15" />
        <path d="M21 20v-5h-5" />
      </>
    ),
    manage: (
      <>
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <path d="M8 21h8M12 18v3M7 11h3M14 11h3M7 14h10" />
      </>
    ),
  };
  return (
    <span className={styles.featureIcon} data-tone={id} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {paths[id]}
      </svg>
    </span>
  );
}

function TrackIcon({ id }: { id: TrackId }): ReactNode {
  const paths: Record<TrackId, ReactNode> = {
    deploy: (
      <>
        <rect x="3" y="4" width="18" height="6" rx="1.5" />
        <rect x="3" y="14" width="18" height="6" rx="1.5" />
        <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
        <circle cx="7" cy="17" r="1" fill="currentColor" stroke="none" />
      </>
    ),
    develop: <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" />,
    internals: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
      </>
    ),
    store: <path d="m12 3 9 5v9l-9 5-9-5V8Zm-9 5 9 5 9-5M12 13v9" />,
  };
  return (
    <span className={styles.trackIcon} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        {paths[id]}
      </svg>
    </span>
  );
}

const INSTALL_CMD = "go install github.com/AlonaBot/AlonaBot/cmd/alonabot@v0.8.0";

export default function Home(): ReactNode {
  const { siteConfig, i18n } = useDocusaurusContext();
  const { withBaseUrl } = useBaseUrlUtils();
  const [copied, setCopied] = useState(false);
  const url = (p: string) => withBaseUrl(p, { forcePrependBaseUrl: true });

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  const features: Array<[CapabilityId, string, string, string]> = [
    ["isolation", "进程隔离", "插件、Adapter 与 Agent 独立运行，单点崩溃由 Core 接管重启。", "/docs/internals/architecture"],
    ["modular", "按需组合", "聊天平台、AI 与管理界面各自安装，随时替换而不改 Core。", "/docs/usage/install"],
    ["sleep", "空闲即休眠", "释放闲置插件的内存，消息、定时或服务调用到来时自动唤醒。", `/docs/usage/settings#${i18n.currentLocale === "en" ? "save-memory" : "节省内存"}`],
    ["develop", "专注 Go 开发", "命令绑定、事件、SQLite、渲染与配置表单，统一 SDK 直接提供。", "/docs/tutorial/project"],
    ["reload", "保存即可运行", "源码自动编译与热重载，在终端直接验证回复与测试。", "/docs/quick-start"],
    ["manage", "统一管理", "实例、模型、工具策略、执行追踪与日志，在 WebUI 集中掌控。", "/docs/usage/webui"],
  ];

  const tracks: Array<[TrackId, string, string, string]> = [
    ["deploy", "部署与使用", "Docker 一键启动、平台接入、WebUI 与 AI 对话配置。", "/docs/usage/install"],
    ["develop", "开发指南", "从首个命令插件到 AI 工具、Agent 轮次与自定义 Adapter。", "/docs/quick-start"],
    ["internals", "核心原理", "动画拆解消息路由、代次休眠、协议 3.0 与工具确认闭环。", "/docs/internals/architecture"],
    ["store", "插件商店", "浏览官方与社区组件，在线检参并一键提交你的插件。", "/store"],
  ];

  return (
    <Layout
      title={translate({ id: "home.pageTitle", message: "首页" })}
      description={siteConfig.tagline}
    >
      <main className={styles.home}>
        <section className={styles.hero}>
          <div className={styles.intro}>
            <div className={styles.metaRow}>
              <span className={styles.version}>
                {siteConfig.customFields?.currentVersion as string}
              </span>
              <span className={styles.metaText}>
                <Translate id="home.protocol">组件协议 3.0 · Go 1.27.5+</Translate>
              </span>
            </div>
            <BrandWordmark />
            <p className={styles.lead}>
              <Translate id="home.headline">用 Go，构建你的聊天机器人。</Translate>
            </p>
            <p className={styles.summary}>
              <Translate id="home.summary">接入聊天平台，组合插件与 AI，在一个界面管理。</Translate>
            </p>
            <div className={styles.actions}>
              <Link className="button button--primary button--lg" to={url("/docs/usage/install")}>
                <Translate id="home.install">部署机器人</Translate>
              </Link>
              <Link className="button button--secondary button--lg" to={url("/docs/quick-start")}>
                <Translate id="home.develop">开发插件</Translate>
              </Link>
              <Link className="button button--secondary button--lg" to={url("/docs/internals/architecture")}>
                <Translate id="home.internals">核心原理</Translate>
              </Link>
            </div>
            <div className={styles.quickCmd}>
              <span className={styles.quickPrompt} aria-hidden="true">$</span>
              <code>{INSTALL_CMD}</code>
              <button
                type="button"
                className={styles.quickCopy}
                onClick={() => void copyCommand()}
                aria-label={translate({ id: "home.copyInstall", message: "复制安装命令" })}
              >
                {copied
                  ? translate({ id: "home.copied", message: "已复制" })
                  : translate({ id: "home.copy", message: "复制" })}
              </button>
            </div>
          </div>

          <div className={styles.visual}>
            <HeroArchitecture />
          </div>
        </section>

        <section
          className={styles.features}
          aria-label={translate({ id: "home.features", message: "核心能力" })}
        >
          {features.map(([id, title, body, to]) => (
            <article className={styles.feature} key={id}>
              <div className={styles.featureHead}>
                <CapabilityIcon id={id} />
                <h2>
                  <Link to={url(to)}>
                    {translate({ id: "home.capability." + id + ".title", message: title })}
                  </Link>
                </h2>
              </div>
              <p>{translate({ id: "home.capability." + id + ".body", message: body })}</p>
            </article>
          ))}
        </section>

        <section
          className={styles.tracks}
          aria-label={translate({ id: "home.read", message: "按角色进入文档" })}
        >
          {tracks.map(([id, title, desc, to]) => (
            <Link className={styles.trackCard} to={url(to)} key={id}>
              <div className={styles.trackTop}>
                <TrackIcon id={id} />
                <h2>{translate({ id: "home.track." + id + ".title", message: title })}</h2>
              </div>
              <p>{translate({ id: "home.track." + id + ".desc", message: desc })}</p>
            </Link>
          ))}
        </section>
      </main>
    </Layout>
  );
}
