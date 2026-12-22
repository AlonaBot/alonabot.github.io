import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { translate } from "@docusaurus/Translate";
import type { Role } from "./catalog";
import {
  buildSubmitIssueURL,
  InspectError,
  inspectRepository,
  MAX_TAGS,
  parseTags,
  validateRepo,
  type InspectErrorCode,
  type RepoInspection,
} from "./publish";
import styles from "./styles.module.css";

const AUTO_INSPECT_DEBOUNCE_MS = 550;

type InspectState =
  | { status: "idle" }
  | { status: "debouncing"; repo: string }
  | { status: "checking"; repo: string }
  | { status: "ok"; data: RepoInspection }
  | { status: "error"; repo: string; code: InspectErrorCode; detail?: string };

interface PublishModalProps {
  open: boolean;
  existingRepos: ReadonlySet<string>;
  roleLabels: Record<Role, string>;
  onClose: () => void;
}

function formatInspectError(code: InspectErrorCode, detail?: string): string {
  switch (code) {
    case "NO_RELEASE":
      return translate({
        id: "store.publish.inspectNoRelease",
        message: "未找到公开仓库或正式 Release，请确认仓库公开并已发布正式 Release。",
      });
    case "RATE_LIMIT":
      return translate({
        id: "store.publish.inspectRateLimit",
        message: "GitHub 公开接口请求频率暂时受限，请稍后点击重试。",
      });
    case "INVALID_RELEASE_TAG":
      return translate(
        {
          id: "store.publish.inspectInvalidTag",
          message: "最新 Release 标签（{detail}）不是合法的 SemVer 版本号。",
        },
        { detail: detail ?? "" },
      );
    case "MANIFEST_MISSING":
      return translate(
        {
          id: "store.publish.inspectManifestMissing",
          message: "在最新 Release 标签（{detail}）根目录未找到 plugin.yaml，无法自动识别组件角色。",
        },
        { detail: detail ?? "" },
      );
    case "MANIFEST_INVALID_ROLE":
      return translate(
        {
          id: "store.publish.inspectInvalidRole",
          message: "plugin.yaml 中的 role（{detail}）无效，仅支持 plugin、adapter、agent 或 webui。",
        },
        { detail: detail ?? "" },
      );
    case "MANIFEST_INVALID":
      return translate(
        {
          id: "store.publish.inspectManifestInvalid",
          message: "plugin.yaml 缺少必填字段或格式不符合规范（{detail}）。",
        },
        { detail: detail ?? "" },
      );
    case "VERSION_MISMATCH":
      return translate(
        {
          id: "store.publish.inspectVersionMismatch",
          message: "plugin.yaml 的 version 与最新 Release 标签不一致（{detail}）。",
        },
        { detail: detail ?? "" },
      );
    case "SOURCE_MISMATCH":
      return translate(
        {
          id: "store.publish.inspectSourceMismatch",
          message: "plugin.yaml 的 source（{detail}）与当前仓库不一致。",
        },
        { detail: detail ?? "" },
      );
    case "NO_ARCHIVE":
      return translate(
        {
          id: "store.publish.inspectNoArchive",
          message: "最新 Release 未包含命名合规的平台归档（需形如 {detail}）。",
        },
        { detail: detail ?? "<id>-<version>-<platform>.tar.gz" },
      );
    case "NETWORK_ERROR":
    default:
      return translate({
        id: "store.publish.inspectNetworkError",
        message: "自动检查失败，请检查网络连接后重试。",
      });
  }
}

export default function PublishModal({
  open,
  existingRepos,
  roleLabels,
  onClose,
}: PublishModalProps): ReactNode {
  const [repoInput, setRepoInput] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [checked, setChecked] = useState([false, false, false]);
  const [repoTouched, setRepoTouched] = useState(false);
  const [inspectState, setInspectState] = useState<InspectState>({ status: "idle" });
  const [retryNonce, setRetryNonce] = useState(0);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cacheRef = useRef<Map<string, RepoInspection>>(new Map());
  const requestSeqRef = useRef(0);
  const skipDebounceRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
      abortRef.current?.abort();
    };
  }, [open]);

  const repoCheck = useMemo(
    () => validateRepo(repoInput, existingRepos),
    [repoInput, existingRepos],
  );
  const tagCheck = useMemo(() => parseTags(tagsInput), [tagsInput]);

  useEffect(() => {
    if (!open) return;
    abortRef.current?.abort();
    abortRef.current = null;

    if (repoCheck.error !== null) {
      skipDebounceRef.current = false;
      setInspectState({ status: "idle" });
      return;
    }

    const targetRepo = repoCheck.repo;
    const cacheKey = targetRepo.toLowerCase();
    const skipDebounce = skipDebounceRef.current;
    skipDebounceRef.current = false;

    if (!skipDebounce) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        setInspectState({ status: "ok", data: cached });
        return;
      }
    }

    const seq = ++requestSeqRef.current;
    setInspectState({ status: skipDebounce ? "checking" : "debouncing", repo: targetRepo });

    const delay = skipDebounce ? 0 : AUTO_INSPECT_DEBOUNCE_MS;
    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      abortRef.current = controller;
      setInspectState({ status: "checking", repo: targetRepo });

      inspectRepository(targetRepo, controller.signal)
        .then((data) => {
          if (controller.signal.aborted || requestSeqRef.current !== seq) return;
          cacheRef.current.set(cacheKey, data);
          setInspectState({ status: "ok", data });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || requestSeqRef.current !== seq) return;
          if (error instanceof InspectError) {
            setInspectState({
              status: "error",
              repo: targetRepo,
              code: error.code,
              detail: error.detail,
            });
            return;
          }
          setInspectState({
            status: "error",
            repo: targetRepo,
            code: "NETWORK_ERROR",
          });
        });
    }, delay);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [open, repoCheck.error, repoCheck.repo, retryNonce]);

  const allConfirmed = checked.every(Boolean);
  const canSubmit =
    repoCheck.error === null &&
    inspectState.status === "ok" &&
    tagCheck.invalid.length === 0 &&
    !tagCheck.truncated &&
    allConfirmed;

  const issueURL = useMemo(() => {
    if (repoCheck.error !== null || inspectState.status !== "ok") return "";
    return buildSubmitIssueURL({
      repo: inspectState.data.repo,
      role: inspectState.data.role,
      tags: tagCheck.tags,
      releaseUrl: inspectState.data.releaseUrl,
    });
  }, [repoCheck.error, inspectState, tagCheck.tags]);

  if (!open || typeof document === "undefined") return null;

  const handleRetry = () => {
    if (repoCheck.error !== null) return;
    cacheRef.current.delete(repoCheck.repo.toLowerCase());
    skipDebounceRef.current = true;
    setRetryNonce((value) => value + 1);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setRepoTouched(true);
    if (!canSubmit || !issueURL) return;
    window.open(issueURL, "_blank", "noopener,noreferrer");
  };

  const handleCopyURL = async () => {
    if (!canSubmit || !issueURL) return;
    try {
      await navigator.clipboard.writeText(issueURL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  const repoErrorMessage =
    repoTouched && repoCheck.error === "empty"
      ? translate({ id: "store.publish.repoRequired", message: "请填写 GitHub 仓库（owner/name）。" })
      : repoTouched && repoCheck.error === "format"
        ? translate({ id: "store.publish.repoInvalid", message: "格式无效，请使用 owner/name 或完整 GitHub 仓库地址。" })
        : repoCheck.error === "duplicate"
          ? translate({ id: "store.publish.repoDuplicate", message: "该仓库已收录在官方插件商店中，无需重复申请。" })
          : null;

  const isChecking = inspectState.status === "debouncing" || inspectState.status === "checking";

  const confirmTexts = [
    translate({
      id: "store.publish.confirmArchive",
      message: "该 Release 已上传含 plugin.yaml 与必要资源的平台归档。",
    }),
    translate({
      id: "store.publish.confirmUnique",
      message: "仓库包含实际可运行组件，且官方商店中没有重复条目。",
    }),
    translate({
      id: "store.publish.confirmReview",
      message: "我理解收录申请由维护者审核，并在 GitHub Issue 中最终提交。",
    }),
  ];

  return createPortal(
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-modal-title"
      >
        <header className={styles.modalHeader}>
          <div>
            <h2 id="publish-modal-title">
              {translate({ id: "store.publish.title", message: "发布组件到插件商店" })}
            </h2>
            <p className={styles.modalSubtitle}>
              {translate({
                id: "store.publish.subtitle",
                message:
                  "输入仓库后自动检查最新 Release 与 plugin.yaml 并识别组件角色，校验通过后自动预填官方 GitHub Issue 模板。",
              })}
            </p>
          </div>
          <button
            type="button"
            className={styles.modalClose}
            onClick={onClose}
            aria-label={translate({ id: "store.publish.close", message: "关闭弹窗" })}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="m6 6 12 12M6 18 18 6" />
            </svg>
          </button>
        </header>

        <form className={styles.modalForm} onSubmit={handleSubmit} noValidate>
          <div className={styles.field}>
            <label htmlFor="publish-repo">
              {translate({ id: "store.publish.repoLabel", message: "GitHub 仓库" })}
              <span className={styles.required}>*</span>
            </label>
            <div className={styles.repoInputWrap}>
              <input
                ref={inputRef}
                id="publish-repo"
                type="text"
                spellCheck={false}
                value={repoInput}
                placeholder="yourname/alonabot-plugin-todo"
                onChange={(event) => {
                  const next = event.target.value;
                  setRepoInput(next);
                  if (!next.trim()) setRepoTouched(false);
                }}
                onBlur={() => {
                  if (repoInput.trim()) setRepoTouched(true);
                }}
                aria-invalid={Boolean(repoErrorMessage || inspectState.status === "error")}
              />
              {isChecking ? (
                <span className={styles.repoStatusIcon} aria-hidden="true">
                  <span className={styles.spinner} />
                </span>
              ) : inspectState.status === "ok" ? (
                <span className={`${styles.repoStatusIcon} ${styles.repoStatusOk}`} aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                  </svg>
                </span>
              ) : inspectState.status === "error" || repoErrorMessage ? (
                <span className={`${styles.repoStatusIcon} ${styles.repoStatusErr}`} aria-hidden="true">
                  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="10" cy="10" r="7.5" />
                    <path d="M10 6.5v4.2M10 13.7h.01" />
                  </svg>
                </span>
              ) : null}
            </div>
            {repoCheck.repo && repoCheck.repo !== repoInput.trim() && !repoErrorMessage ? (
              <p className={styles.fieldHint}>
                {translate(
                  { id: "store.publish.repoNormalized", message: "已自动规范为：{repo}" },
                  { repo: repoCheck.repo },
                )}
              </p>
            ) : null}
            {repoErrorMessage ? (
              <p className={styles.fieldError} role="alert">{repoErrorMessage}</p>
            ) : null}
          </div>

          {isChecking ? (
            <div className={styles.inspectPending} role="status" aria-live="polite">
              <span className={styles.spinner} aria-hidden="true" />
              <span>
                {translate({
                  id: "store.publish.inspecting",
                  message: "正在自动检查最新 Release、plugin.yaml 与平台归档…",
                })}
              </span>
            </div>
          ) : null}

          {inspectState.status === "error" ? (
            <div className={styles.inspectError} role="alert">
              <div className={styles.inspectErrorBody}>
                <p className={styles.inspectErrorTitle}>
                  {formatInspectError(inspectState.code, inspectState.detail)}
                </p>
                <p className={styles.inspectErrorHint}>
                  {translate({
                    id: "store.publish.inspectBlockedHint",
                    message: "自动检查通过后方可提交收录申请。",
                  })}
                </p>
              </div>
              <button
                type="button"
                className={styles.retryButton}
                onClick={handleRetry}
              >
                {translate({ id: "store.publish.retry", message: "重试检查" })}
              </button>
            </div>
          ) : null}

          {inspectState.status === "ok" ? (
            <section className={styles.inspectCard} role="status" aria-live="polite">
              <header className={styles.inspectCardHeader}>
                <div className={styles.inspectIdentity}>
                  <span className={styles.inspectCheckBadge} aria-hidden="true">
                    <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                    </svg>
                  </span>
                  <div className={styles.inspectTitleGroup}>
                    <strong>{inspectState.data.name}</strong>
                    <code>{inspectState.data.id}</code>
                  </div>
                </div>
                <span className={styles.role} data-role={inspectState.data.role}>
                  {roleLabels[inspectState.data.role]}
                </span>
              </header>
              <dl className={styles.inspectMeta}>
                <div>
                  <dt>{translate({ id: "store.publish.detectedRelease", message: "最新 Release" })}</dt>
                  <dd>
                    <a
                      href={inspectState.data.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.inspectLink}
                    >
                      {inspectState.data.tagName}
                      <span aria-hidden="true"> ↗</span>
                    </a>
                  </dd>
                </div>
                <div>
                  <dt>{translate({ id: "store.publish.detectedArchives", message: "平台归档" })}</dt>
                  <dd className={styles.platformList}>
                    {inspectState.data.platforms.map((platform) => (
                      <span key={platform} className={styles.platformPill}>
                        {platform}
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>
              {inspectState.data.warnings.includes("MISSING_MARKET_PREFIX") ? (
                <p className={styles.inspectWarning}>
                  {translate(
                    {
                      id: "store.publish.warnMarketPrefix",
                      message: "提示：组件 ID 建议使用市场前缀 alonabot-{role}-，否则可能仅支持本地安装。",
                    },
                    { role: inspectState.data.role },
                  )}
                </p>
              ) : null}
            </section>
          ) : null}

          <div className={styles.field}>
            <label htmlFor="publish-tags">
              {translate({ id: "store.publish.tagsLabel", message: "检索标签（可选，逗号或空格分隔）" })}
            </label>
            <input
              id="publish-tags"
              type="text"
              value={tagsInput}
              placeholder="todo, productivity, utilities"
              onChange={(event) => setTagsInput(event.target.value)}
            />
            {tagCheck.tags.length > 0 ? (
              <ul className={styles.tagPreview}>
                {tagCheck.tags.map((tag) => (
                  <li key={tag} className={styles.tagChip}>
                    <span className={styles.tagDot} aria-hidden="true" />
                    <span>{tag}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {tagCheck.invalid.length > 0 ? (
              <p className={styles.fieldError} role="alert">
                {translate(
                  {
                    id: "store.publish.tagsInvalid",
                    message: "以下标签包含非法字符或过长：{tags}",
                  },
                  { tags: tagCheck.invalid.join(", ") },
                )}
              </p>
            ) : null}
            {tagCheck.truncated ? (
              <p className={styles.fieldError} role="alert">
                {translate(
                  { id: "store.publish.tagsTooMany", message: "最多填写 {max} 个标签。" },
                  { max: String(MAX_TAGS) },
                )}
              </p>
            ) : null}
          </div>

          <fieldset className={styles.confirmList}>
            <legend>
              {translate({ id: "store.publish.confirmLegend", message: "提交前确认" })}
            </legend>
            {confirmTexts.map((text, index) => (
              <label key={index} className={styles.confirmItem}>
                <input
                  type="checkbox"
                  checked={checked[index]}
                  onChange={(event) => {
                    const nextValue = event.target.checked;
                    setChecked((prev) =>
                      prev.map((val, i) => (i === index ? nextValue : val)),
                    );
                  }}
                />
                <span>{text}</span>
              </label>
            ))}
          </fieldset>

          <footer className={styles.modalFooter}>
            <button
              type="button"
              className="button button--secondary"
              disabled={!canSubmit}
              onClick={() => void handleCopyURL()}
            >
              {copied
                ? translate({ id: "store.publish.copied", message: "已复制 Issue 链接" })
                : translate({ id: "store.publish.copy", message: "复制预填链接" })}
            </button>
            <button
              type="submit"
              className="button button--primary"
              disabled={!canSubmit}
            >
              {translate({ id: "store.publish.submit", message: "前往 GitHub 提交收录申请" })}
            </button>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
  );
}
