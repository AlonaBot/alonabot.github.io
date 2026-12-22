import { roles, type Role } from "./catalog";

export const OFFICIAL_STORE_REPO = "AlonaBot/plugin-store";
const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/;
const TAG_PATTERN = /^[a-zA-Z0-9\u4e00-\u9fff][a-zA-Z0-9\u4e00-\u9fff._-]{0,31}$/;
// SemVer 2.0 官方正则，与 Core contracts/manifest/manifest.go 一致。
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const MARKET_SUFFIX_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SUPPORTED_PLATFORMS = [
  { suffix: "any", label: "any" },
  { suffix: "linux-amd64", label: "linux/amd64" },
  { suffix: "linux-arm64", label: "linux/arm64" },
  { suffix: "windows-amd64", label: "windows/amd64" },
  { suffix: "darwin-amd64", label: "darwin/amd64" },
  { suffix: "darwin-arm64", label: "darwin/arm64" },
] as const;

export const MAX_TAGS = 8;

/** 将用户粘贴的 GitHub URL 或 owner/repo 规范化为 owner/repo。 */
export function normalizeRepo(raw: string): string {
  let value = raw.trim();
  value = value.replace(/^https?:\/\/(?:www\.)?github\.com\//i, "");
  value = value.replace(/\/+$/, "");
  value = value.replace(/\.git$/i, "");
  const parts = value.split("/").filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`;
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

export type InspectErrorCode =
  | "NO_RELEASE"
  | "RATE_LIMIT"
  | "NETWORK_ERROR"
  | "INVALID_RELEASE_TAG"
  | "MANIFEST_MISSING"
  | "MANIFEST_INVALID"
  | "MANIFEST_INVALID_ROLE"
  | "VERSION_MISMATCH"
  | "SOURCE_MISMATCH"
  | "NO_ARCHIVE";

export type InspectWarning = "MISSING_MARKET_PREFIX";

export class InspectError extends Error {
  readonly code: InspectErrorCode;
  readonly detail?: string;

  constructor(code: InspectErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "InspectError";
    this.code = code;
    this.detail = detail;
  }
}

export type ParsedManifest = {
  id: string;
  name: string;
  version: string;
  role: Role;
  source: string;
  description?: string;
  author?: string;
};

export type RepoInspection = {
  repo: string;
  role: Role;
  id: string;
  name: string;
  version: string;
  tagName: string;
  releaseUrl: string;
  description?: string;
  author?: string;
  platforms: string[];
  assetCount: number;
  warnings: InspectWarning[];
};

function decodeDoubleQuoted(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "\\" && i + 1 < value.length) {
      const next = value[i + 1];
      i += 1;
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === '"') out += '"';
      else if (next === "\\") out += "\\";
      else out += next;
      continue;
    }
    if (ch === '"') break;
    out += ch;
  }
  return out;
}

function decodeSingleQuoted(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === "'") {
      if (value[i + 1] === "'") {
        out += "'";
        i += 1;
        continue;
      }
      break;
    }
    out += value[i];
  }
  return out;
}

function parseScalarValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.startsWith("#")) return "";
  if (trimmed.startsWith('"')) {
    return decodeDoubleQuoted(trimmed.slice(1)).trim();
  }
  if (trimmed.startsWith("'")) {
    return decodeSingleQuoted(trimmed.slice(1)).trim();
  }
  const commentIndex = trimmed.search(/\s+#/);
  const unquoted = (commentIndex >= 0 ? trimmed.slice(0, commentIndex) : trimmed).trim();
  if (unquoted === "null" || unquoted === "~") return "";
  return unquoted;
}

function isBlockScalarHeader(rawValue: string): boolean {
  const withoutComment = rawValue.trim().replace(/\s+#.*$/, "").trim();
  return /^[|>][+-]?\d*$/.test(withoutComment);
}

/** 轻量级解析 plugin.yaml 顶层标量并按 Core manifest 规则校验必填字段与角色。 */
export function parsePluginManifest(raw: string): ParsedManifest {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const fields: Record<string, string> = {};
  let hasContent = false;
  let blockKey: string | null = null;
  let blockLines: string[] = [];

  const flushBlock = () => {
    if (blockKey !== null) {
      fields[blockKey] = blockLines.join(" ").trim();
      blockKey = null;
      blockLines = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (blockKey !== null) {
      if (!trimmed) {
        blockLines.push("");
        continue;
      }
      if (/^[ \t]+/.test(line)) {
        blockLines.push(trimmed);
        continue;
      }
      flushBlock();
    }

    if (!trimmed || trimmed.startsWith("#")) continue;
    if (trimmed === "---") {
      if (hasContent) {
        throw new InspectError("MANIFEST_INVALID", "multiple YAML documents");
      }
      continue;
    }
    if (trimmed === "...") {
      break;
    }
    // 跳过缩进子块（如 plugin_dependencies / adapter_dependencies）
    if (/^[ \t]+/.test(line)) continue;

    hasContent = true;
    const match = /^([a-zA-Z0-9_]+)\s*:(.*)$/.exec(line);
    if (!match) continue;

    const [, key, rest] = match;
    if (isBlockScalarHeader(rest)) {
      blockKey = key;
      blockLines = [];
      continue;
    }
    fields[key] = parseScalarValue(rest);
  }
  flushBlock();

  if (!hasContent) {
    throw new InspectError("MANIFEST_INVALID", "empty");
  }

  // 未显式声明 role 时按 Core contracts/manifest 规则缺省为 plugin。
  const hasRole = Object.prototype.hasOwnProperty.call(fields, "role");
  const rawRole = hasRole ? fields.role : "plugin";
  if (!roles.includes(rawRole as Role)) {
    throw new InspectError("MANIFEST_INVALID_ROLE", rawRole || "(empty)");
  }
  const role = rawRole as Role;

  const id = fields.id ?? "";
  if (!id) {
    throw new InspectError("MANIFEST_INVALID", "id");
  }
  for (const marketRole of roles) {
    const prefix = `alonabot-${marketRole}-`;
    if (id.startsWith(prefix)) {
      const suffix = id.slice(prefix.length);
      if (marketRole !== role || !MARKET_SUFFIX_PATTERN.test(suffix)) {
        throw new InspectError("MANIFEST_INVALID", `id (${id}) / role (${role})`);
      }
      break;
    }
  }

  const name = fields.name ?? "";
  if (!name) {
    throw new InspectError("MANIFEST_INVALID", "name");
  }

  const version = fields.version ?? "";
  if (!SEMVER_PATTERN.test(version)) {
    throw new InspectError("MANIFEST_INVALID", `version (${version || "empty"})`);
  }

  const source = fields.source ?? "";
  if (!source) {
    throw new InspectError("MANIFEST_INVALID", "source");
  }

  return {
    id,
    name,
    version,
    role,
    source,
    description: fields.description || undefined,
    author: fields.author || undefined,
  };
}

function matchReleasePlatforms(
  assetNames: readonly string[],
  id: string,
  version: string,
): string[] {
  const matched: string[] = [];
  for (const platform of SUPPORTED_PLATFORMS) {
    const expectedName = `${id}-${version}-${platform.suffix}.tar.gz`;
    const suffix = `-${platform.suffix}.tar.gz`;
    const samePlatformAssets = assetNames.filter((name) => name.endsWith(suffix));
    if (samePlatformAssets.length > 1) {
      throw new InspectError("NO_ARCHIVE", `duplicate ${platform.label} archive`);
    }
    if (samePlatformAssets.length === 1 && samePlatformAssets[0] === expectedName) {
      matched.push(platform.label);
    }
  }
  if (matched.length === 0) {
    throw new InspectError("NO_ARCHIVE", `${id}-${version}-<platform>.tar.gz`);
  }
  return matched;
}

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof DOMException && error.name === "AbortError");
}

function isValidReleaseURL(urlText: string, repo: string, tagName: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlText);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
    return false;
  }
  const expectedPath = `/${repo}/releases/tag/${tagName}`;
  return (
    parsed.pathname.toLowerCase() === expectedPath.toLowerCase() &&
    parsed.pathname.endsWith(`/releases/tag/${tagName}`)
  );
}

async function fetchRawManifest(
  repo: string,
  tagName: string,
  signal: AbortSignal,
): Promise<string> {
  const encodedTag = encodeURIComponent(tagName);
  const candidates = [
    `https://raw.githubusercontent.com/${repo}/${encodedTag}/plugin.yaml`,
    `https://cdn.jsdelivr.net/gh/${repo}@${encodedTag}/plugin.yaml`,
  ];

  let lastStatus: number | null = null;
  for (const url of candidates) {
    try {
      const response = await fetch(url, { signal });
      if (response.ok) {
        return await response.text();
      }
      if (response.status === 404) {
        throw new InspectError("MANIFEST_MISSING", tagName);
      }
      lastStatus = response.status;
    } catch (error) {
      if (error instanceof InspectError || isAbortError(error, signal)) {
        throw error;
      }
      // 网络异常时继续尝试镜像源
    }
  }
  throw new InspectError(
    "NETWORK_ERROR",
    lastStatus ? `HTTP ${lastStatus}` : undefined,
  );
}

/** 自动检查仓库最新正式 Release、对应 Tag 的 plugin.yaml 与平台归档。 */
export async function inspectRepository(
  repo: string,
  signal: AbortSignal,
): Promise<RepoInspection> {
  let releaseResponse: Response;
  try {
    releaseResponse = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      signal,
      headers: { Accept: "application/vnd.github+json" },
    });
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    throw new InspectError("NETWORK_ERROR");
  }

  if (releaseResponse.status === 404) {
    throw new InspectError("NO_RELEASE");
  }
  if (releaseResponse.status === 403 || releaseResponse.status === 429) {
    throw new InspectError("RATE_LIMIT");
  }
  if (!releaseResponse.ok) {
    throw new InspectError("NETWORK_ERROR", `HTTP ${releaseResponse.status}`);
  }

  const releaseData = (await releaseResponse.json()) as {
    html_url?: unknown;
    tag_name?: unknown;
    assets?: unknown;
  };
  if (typeof releaseData.html_url !== "string" || typeof releaseData.tag_name !== "string") {
    throw new InspectError("NETWORK_ERROR", "invalid release payload");
  }

  const tagName = releaseData.tag_name;
  const releaseUrl = releaseData.html_url;
  const releaseVersion = tagName.replace(/^v/, "");
  if (!SEMVER_PATTERN.test(releaseVersion) || !isValidReleaseURL(releaseUrl, repo, tagName)) {
    throw new InspectError("INVALID_RELEASE_TAG", tagName);
  }

  const assetNames = Array.isArray(releaseData.assets)
    ? releaseData.assets
        .map((item) =>
          typeof item === "object" && item !== null && typeof (item as { name?: unknown }).name === "string"
            ? (item as { name: string }).name
            : "",
        )
        .filter(Boolean)
    : [];

  const manifestRaw = await fetchRawManifest(repo, tagName, signal);
  const manifest = parsePluginManifest(manifestRaw);

  if (manifest.version !== releaseVersion) {
    throw new InspectError("VERSION_MISMATCH", `${manifest.version} ≠ ${tagName}`);
  }
  if (manifest.source.toLowerCase() !== `github.com/${repo.toLowerCase()}`) {
    throw new InspectError("SOURCE_MISMATCH", manifest.source);
  }

  const platforms = matchReleasePlatforms(assetNames, manifest.id, manifest.version);
  const canonicalRepo = manifest.source.slice("github.com/".length);
  const warnings: InspectWarning[] = [];
  if (!manifest.id.startsWith(`alonabot-${manifest.role}-`)) {
    warnings.push("MISSING_MARKET_PREFIX");
  }

  return {
    repo: canonicalRepo,
    role: manifest.role,
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    tagName,
    releaseUrl,
    description: manifest.description,
    author: manifest.author,
    platforms,
    assetCount: assetNames.length,
    warnings,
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
