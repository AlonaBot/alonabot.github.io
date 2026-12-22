import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { translate } from "@docusaurus/Translate";
import { roles, type Role } from "./catalog";
import {
  buildSubmitIssueURL,
  fetchLatestRelease,
  MAX_TAGS,
  parseTags,
  validateReleaseURL,
  validateRepo,
  type LatestReleaseInfo,
} from "./publish";
import styles from "./styles.module.css";

interface PublishModalProps {
  open: boolean;
  existingRepos: ReadonlySet<string>;
  roleLabels: Record<Role, string>;
  onClose: () => void;
}

export default function PublishModal({
  open,
  existingRepos,
  roleLabels,
  onClose,
}: PublishModalProps): ReactNode {
  const [repoInput, setRepoInput] = useState("");
  const [role, setRole] = useState<Role>("plugin");
  const [releaseInput, setReleaseInput] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [checked, setChecked] = useState([false, false, false]);
  const [touched, setTouched] = useState({ repo: false, release: false });
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<LatestReleaseInfo | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
      abortRef.current?.abort();
    };
  }, [open, onClose]);

  const repoCheck = useMemo(
    () => validateRepo(repoInput, existingRepos),
    [repoInput, existingRepos],
  );
  const releaseCheck = useMemo(
    () => validateReleaseURL(releaseInput, repoCheck.repo),
    [releaseInput, repoCheck.repo],
  );
  const tagCheck = useMemo(() => parseTags(tagsInput), [tagsInput]);

  const allConfirmed = checked.every(Boolean);
  const canSubmit =
    repoCheck.error === null &&
    releaseCheck.error === null &&
    tagCheck.invalid.length === 0 &&
    !tagCheck.truncated &&
    allConfirmed;

  const issueURL = useMemo(() => {
    if (repoCheck.error !== null || releaseCheck.error !== null) return "";
    return buildSubmitIssueURL({
      repo: repoCheck.repo,
      role,
      tags: tagCheck.tags,
      releaseUrl: releaseCheck.url,
    });
  }, [repoCheck, role, tagCheck.tags, releaseCheck]);

  if (!open) return null;

  const handleDetectRelease = async () => {
    if (repoCheck.error === "empty" || repoCheck.error === "format") {
      setTouched((prev) => ({ ...prev, repo: true }));
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setDetecting(true);
    setDetectError(null);
    setDetected(null);
    try {
      const info = await fetchLatestRelease(repoCheck.repo, controller.signal);
      setDetected(info);
      setReleaseInput(info.htmlUrl);
      setTouched((prev) => ({ ...prev, release: true }));
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof Error ? error.message : "";
      if (code === "NOT_FOUND") {
        setDetectError(
          translate({
            id: "store.publish.detectNotFound",
            message: "未找到公开的正式 Release，请先在 GitHub 发布 Release 或手动填写地址。",
          }),
        );
      } else if (code === "RATE_LIMIT") {
        setDetectError(
          translate({
            id: "store.publish.detectRateLimit",
            message: "GitHub 公开接口暂时触发限流，请直接手动粘贴 Release 地址。",
          }),
        );
      } else {
        setDetectError(
          translate({
            id: "store.publish.detectFailed",
            message: "自动检测失败，请直接手动粘贴 Release 地址。",
          }),
        );
      }
    } finally {
      if (!controller.signal.aborted) setDetecting(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched({ repo: true, release: true });
    if (!canSubmit || !issueURL) return;
    window.open(issueURL, "_blank", "noopener,noreferrer");
  };

  const handleCopyURL = async () => {
    if (!issueURL) return;
    try {
      await navigator.clipboard.writeText(issueURL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 忽略剪贴板权限异常
    }
  };

  const repoErrorMessage =
    touched.repo && repoCheck.error === "empty"
      ? translate({ id: "store.publish.repoRequired", message: "请填写 GitHub 仓库（owner/name）。" })
      : touched.repo && repoCheck.error === "format"
        ? translate({ id: "store.publish.repoInvalid", message: "格式无效，请使用 owner/name 或完整 GitHub 仓库地址。" })
        : repoCheck.error === "duplicate"
          ? translate({ id: "store.publish.repoDuplicate", message: "该仓库已收录在官方插件商店中，无需重复申请。" })
          : null;

  const releaseErrorMessage =
    touched.release && releaseCheck.error === "empty"
      ? translate({ id: "store.publish.releaseRequired", message: "请填写最新正式 Release 页面地址。" })
      : touched.release && releaseCheck.error === "format"
        ? translate({
            id: "store.publish.releaseInvalid",
            message: "地址需为 https://github.com/owner/name/releases/tag/v1.0.0 形式。",
          })
        : touched.release && releaseCheck.error === "repo_mismatch"
          ? translate({
              id: "store.publish.releaseMismatch",
              message: "Release 地址所属仓库与上方填写的仓库不一致。",
            })
          : null;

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

  return (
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
                  "在前端校验参数并自动预填官方 GitHub Issue 模板；名称、版本、简介与图标将由商店从最新 Release 自动读取。",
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
            <div className={styles.repoRow}>
              <input
                ref={inputRef}
                id="publish-repo"
                type="text"
                spellCheck={false}
                value={repoInput}
                placeholder="yourname/alonabot-plugin-todo"
                onChange={(event) => {
                  setRepoInput(event.target.value);
                  setDetected(null);
                  setDetectError(null);
                }}
                onBlur={() => setTouched((prev) => ({ ...prev, repo: true }))}
                aria-invalid={Boolean(repoErrorMessage)}
              />
              <button
                type="button"
                className="button button--secondary button--sm"
                disabled={detecting || repoCheck.error === "empty" || repoCheck.error === "format"}
                onClick={() => void handleDetectRelease()}
              >
                {detecting
                  ? translate({ id: "store.publish.detecting", message: "检测中…" })
                  : translate({ id: "store.publish.detect", message: "读取最新 Release" })}
              </button>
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
            {detectError ? (
              <p className={styles.fieldWarn} role="status">{detectError}</p>
            ) : null}
            {detected ? (
              <p className={styles.fieldSuccess} role="status">
                {translate(
                  {
                    id: "store.publish.detectedOk",
                    message: "已检测到最新 Release {tag}（含 {count} 个附件），并自动回填地址。",
                  },
                  { tag: detected.tagName, count: String(detected.assetCount) },
                )}
              </p>
            ) : null}
          </div>

          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              {translate({ id: "store.publish.roleLabel", message: "组件角色" })}
              <span className={styles.required}>*</span>
            </span>
            <div className={styles.rolePicker} role="radiogroup">
              {roles.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={role === item}
                  className={role === item ? styles.roleOptionActive : styles.roleOption}
                  data-role={item}
                  onClick={() => setRole(item)}
                >
                  {roleLabels[item]}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.field}>
            <label htmlFor="publish-release">
              {translate({ id: "store.publish.releaseLabel", message: "Release 地址" })}
              <span className={styles.required}>*</span>
            </label>
            <input
              id="publish-release"
              type="url"
              spellCheck={false}
              value={releaseInput}
              placeholder="https://github.com/yourname/alonabot-plugin-todo/releases/tag/v1.0.0"
              onChange={(event) => setReleaseInput(event.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, release: true }))}
              aria-invalid={Boolean(releaseErrorMessage)}
            />
            {releaseErrorMessage ? (
              <p className={styles.fieldError} role="alert">{releaseErrorMessage}</p>
            ) : null}
          </div>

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
                  onChange={(event) =>
                    setChecked((prev) =>
                      prev.map((val, i) => (i === index ? event.target.checked : val)),
                    )
                  }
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
    </div>
  );
}
