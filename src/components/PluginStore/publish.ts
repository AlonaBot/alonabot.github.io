import type { Role } from "./catalog";

export const OFFICIAL_STORE_REPO = "AlonaBot/plugin-store";
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const TAG_PATTERN = /^[a-zA-Z0-9\u4e00-\u9fff][a-zA-Z0-9\u4e00-\u9fff._-]{0,31}$/;
export const MAX_TAGS = 8;

/** 将用户粘贴的 GitHub URL 或 owner/repo 规范化为 owner/repo。 */
export function normalizeRepo(raw: string): string {
  let value = raw.trim();
  value = value.replace(/^https?:\/\/(?:www\.)?github\.com\//i, "");
  value = value.replace(/\.git$/i, "");
  value = value.replace(/\/+$/, "");
  const parts = value.split("/").filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return value;
}

export type RepoErrorCode = "empty" | "format" | "duplicate";

export function validateRepo(
  raw: string,
  existingRepos: ReadonlySet<string>,
): { repo: string; error: RepoErrorCode | null } {
  const repo = normalizeRepo(raw);
  if (!repo) return { repo: "", error: "empty" };
  if (
    !REPO_PATTERN.test(repo) ||
    repo.split("/").some((part) => part === "." || part === "..")
  ) {
    return { repo, error: "format" };
  }
  if (existingRepos.has(repo.toLowerCase())) {
    return { repo, error: "duplicate" };
  }
  return { repo, error: null };
}

export type ReleaseURLErrorCode = "empty" | "format" | "repo_mismatch";

export function validateReleaseURL(
  raw: string,
  normalizedRepo: string,
): { url: string; error: ReleaseURLErrorCode | null } {
  const url = raw.trim();
  if (!url) return { url: "", error: "empty" };

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { url, error: "format" };
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
    return { url, error: "format" };
  }

  const segments = parsed.pathname.split("/").filter(Boolean);
  // 期望路径：/<owner>/<name>/releases/tag/<tag>
  if (
    segments.length < 5 ||
    segments[2].toLowerCase() !== "releases" ||
    segments[3].toLowerCase() !== "tag" ||
    !segments[4]
  ) {
    return { url, error: "format" };
  }

  const urlRepo = `${segments[0]}/${segments[1]}`;
  if (normalizedRepo && urlRepo.toLowerCase() !== normalizedRepo.toLowerCase()) {
    return { url, error: "repo_mismatch" };
  }

  return { url, error: null };
}

export type TagsValidation = {
  tags: string[];
  invalid: string[];
  truncated: boolean;
};

export function parseTags(raw: string): TagsValidation {
  const tokens = raw
    .split(/[,，\s]+/)
    .map((item) => item.trim().replace(/^#+/, ""))
    .filter(Boolean);

  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!TAG_PATTERN.test(token)) {
      invalid.push(token);
      continue;
    }
    valid.push(token);
  }

  return {
    tags: valid.slice(0, MAX_TAGS),
    invalid,
    truncated: valid.length > MAX_TAGS,
  };
}

export type LatestReleaseInfo = {
  htmlUrl: string;
  tagName: string;
  assetCount: number;
};

export async function fetchLatestRelease(
  repo: string,
  signal: AbortSignal,
): Promise<LatestReleaseInfo> {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    signal,
    headers: { Accept: "application/vnd.github+json" },
  });
  if (response.status === 404) {
    throw new Error("NOT_FOUND");
  }
  if (response.status === 403) {
    throw new Error("RATE_LIMIT");
  }
  if (!response.ok) {
    throw new Error(`HTTP_${response.status}`);
  }
  const data = (await response.json()) as {
    html_url?: unknown;
    tag_name?: unknown;
    assets?: unknown;
  };
  if (typeof data.html_url !== "string" || typeof data.tag_name !== "string") {
    throw new Error("INVALID_RESPONSE");
  }
  return {
    htmlUrl: data.html_url,
    tagName: data.tag_name,
    assetCount: Array.isArray(data.assets) ? data.assets.length : 0,
  };
}

/** 按 AlonaBot/plugin-store submit-plugin.yml 字段构造预填 GitHub Issue URL。 */
export function buildSubmitIssueURL(input: {
  repo: string;
  role: Role;
  tags: readonly string[];
  releaseUrl: string;
}): string {
  const params = new URLSearchParams();
  params.set("template", "submit-plugin.yml");
  params.set("title", `[Index] ${input.repo}`);
  params.set("repo", input.repo);
  params.set("role", input.role);
  if (input.tags.length > 0) {
    params.set("tags", input.tags.join(","));
  }
  params.set("release_url", input.releaseUrl);
  return `https://github.com/${OFFICIAL_STORE_REPO}/issues/new?${params.toString()}`;
}
