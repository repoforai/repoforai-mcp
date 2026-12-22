import { extractReferencedLicensePaths, type ReferencedLicenseInput } from "./spdx.js";

const DEFAULT_GITHUB_API_BASE = "https://api.github.com";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_LICENSE_TEXT_BYTES = 16 * 1024;
const USER_AGENT = "repoforai-mcp/2.2.0";
const GITHUB_API_VERSION = "2022-11-28";

const RESERVED_GITHUB_OWNERS = new Set([
  "topics",
  "trending",
  "explore",
  "marketplace",
  "sponsors",
  "orgs",
  "settings",
  "features",
  "pricing",
  "about",
  "login",
  "signup",
  "search",
  "collections",
  "events",
  "new",
  "notifications",
  "pulls",
  "issues",
]);

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,37}[A-Za-z0-9])?$/;
const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const UNSAFE_SLUG_CHARS_RE = /[\x00-\x1f\x7f\\@%?#\s]/;

export interface GitHubClientOptions {
  token?: string;
  timeoutMs?: number;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface GitHubRepoTelemetry {
  fullName: string;
  owner: string;
  name: string;
  htmlUrl: string;
  description: string;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  openIssues: number;
  archived: boolean;
  disabled: boolean;
  defaultBranch: string;
  createdAt: string;
  pushedAt: string;
  updatedAt: string;
  spdxId: string | null;
  licenseName: string | null;
  licenseText: string | null;
  referencedLicenses?: ReferencedLicenseInput[];
  latestReleaseTag: string | null;
  latestReleaseAt: string | null;
  releaseCount90d: number;
}

export interface GitHubSearchParams {
  query: string;
  language?: string;
  minStars?: number;
  pushedWithinDays?: number;
  limit?: number;
  sort?: "stars" | "updated";
}

interface GitHubLicenseApiObject {
  key?: string | null;
  name?: string | null;
  spdx_id?: string | null;
}

interface GitHubRepoApiResponse {
  full_name?: string;
  name?: string;
  html_url?: string;
  description?: string | null;
  language?: string | null;
  topics?: unknown;
  stargazers_count?: number;
  forks_count?: number;
  open_issues_count?: number;
  archived?: boolean;
  disabled?: boolean;
  default_branch?: string;
  created_at?: string;
  pushed_at?: string;
  updated_at?: string;
  owner?: { login?: string } | null;
  license?: GitHubLicenseApiObject | null;
}

interface GitHubReleaseApiItem {
  tag_name?: string | null;
  name?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
  created_at?: string | null;
}

interface GitHubLicenseFileApiResponse {
  content?: string | null;
  encoding?: string | null;
  license?: GitHubLicenseApiObject | null;
}

interface GitHubSearchApiResponse {
  items?: GitHubRepoApiResponse[];
}

/**
 * Strictly parses and validates a GitHub repository slug (`owner/repo`) or canonical
 * `https://github.com/owner/repo` URL, rejecting path traversal, encoded delimiters,
 * userinfo/port tricks, and non-GitHub hosts (SSRF defense).
 */
export function parseRepoSlug(input: string): { owner: string; name: string } {
  if (typeof input !== "string") {
    throw new Error('Invalid repository identifier: expected a string like "owner/repo".');
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Invalid repository identifier: value cannot be empty (expected "owner/repo").');
  }

  if (UNSAFE_SLUG_CHARS_RE.test(trimmed) || trimmed.includes("..")) {
    throw new Error(
      `Invalid repository identifier "${trimmed}": contains disallowed characters or path traversal segments.`
    );
  }

  let owner = "";
  let rawName = "";
  let parsedAsUrl = false;

  if (trimmed.includes("://") || /^(?:www\.)?github\.com\//i.test(trimmed)) {
    parsedAsUrl = true;
    let url: URL;
    try {
      url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    } catch {
      throw new Error(
        `Invalid GitHub repository URL "${trimmed}": expected "https://github.com/owner/repo".`
      );
    }

    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error(
        `Invalid GitHub repository URL "${trimmed}": only http/https github.com URLs are allowed.`
      );
    }

    const host = url.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      throw new Error(
        `Invalid GitHub repository host "${url.hostname}": only github.com repositories are supported.`
      );
    }

    if (url.port || url.username || url.password || url.search || url.hash) {
      throw new Error(
        `Invalid GitHub repository URL "${trimmed}": ports, credentials, query strings, and fragments are not permitted.`
      );
    }

    const segments = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (segments.length !== 2) {
      throw new Error(
        `Invalid GitHub repository URL "${trimmed}": expected exactly "github.com/owner/repo".`
      );
    }

    owner = segments[0];
    rawName = segments[1];
  } else {
    if (trimmed.includes(":")) {
      throw new Error(
        `Invalid repository identifier "${trimmed}": expected "owner/repo" or "https://github.com/owner/repo".`
      );
    }

    const cleaned = trimmed.replace(/\/+$/, "");
    const parts = cleaned.split("/");
    if (parts.length !== 2) {
      throw new Error(
        `Invalid repository slug "${trimmed}": expected "owner/repo" with exactly two segments.`
      );
    }

    owner = parts[0];
    rawName = parts[1];
  }

  const name =
    rawName.length > 4 && rawName.toLowerCase().endsWith(".git")
      ? rawName.slice(0, -4)
      : rawName;

  if (!OWNER_RE.test(owner)) {
    throw new Error(`Invalid GitHub owner "${owner}": must match GitHub owner naming rules.`);
  }

  if (parsedAsUrl && RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())) {
    throw new Error(
      `Invalid GitHub repository URL "${trimmed}": "${owner}" is a reserved GitHub route, not a repository owner.`
    );
  }

  if (!REPO_NAME_RE.test(name) || name === "." || name === ".." || name.includes("..")) {
    throw new Error(
      `Invalid GitHub repository name "${name}": must match GitHub repository naming rules.`
    );
  }

  return { owner, name };
}

function resolveApiBaseUrl(raw?: string): string {
  const candidate = (raw ?? DEFAULT_GITHUB_API_BASE).trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid GitHub API base URL "${candidate}".`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Invalid GitHub API base URL protocol "${parsed.protocol}".`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("GitHub API base URL must not contain embedded credentials.");
  }
  return candidate.replace(/\/+$/, "");
}

function resolveToken(options?: GitHubClientOptions): string | undefined {
  const raw = options?.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return trimmed || undefined;
}

function resolveTimeoutMs(options?: GitHubClientOptions): number {
  const envVal = Number(process.env.REPOFORAI_TIMEOUT_MS);
  const candidate =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? options.timeoutMs
      : Number.isFinite(envVal) && envVal > 0
        ? envVal
        : DEFAULT_TIMEOUT_MS;
  return Math.max(100, Math.min(120_000, Math.floor(candidate)));
}

function buildGitHubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": USER_AGENT,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function extractApiErrorMessage(bodyText: string): string {
  const trimmed = bodyText.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as { message?: unknown };
    if (typeof parsed?.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // Non-JSON response body
  }
  return trimmed.slice(0, 240);
}

function formatResetTime(headers: Headers): string {
  const resetRaw = headers.get("x-ratelimit-reset");
  if (!resetRaw) return "";
  const resetSec = Number(resetRaw);
  if (!Number.isFinite(resetSec) || resetSec <= 0) return "";
  return ` Rate limit resets at ${new Date(Math.floor(resetSec) * 1000).toISOString()}.`;
}

function buildGitHubHttpError(
  status: number,
  bodyText: string,
  headers: Headers,
  context: string,
  hasToken: boolean
): Error {
  const apiMessage = extractApiErrorMessage(bodyText);

  if (status === 404) {
    return new Error(
      `GitHub ${context} not found (HTTP 404). Verify the owner/repo slug exists and is public (or set GITHUB_TOKEN for private repositories).`
    );
  }

  if (status === 401) {
    return new Error(
      `GitHub API authentication failed (HTTP 401)${apiMessage ? `: ${apiMessage}` : ""}. Verify your GITHUB_TOKEN environment variable.`
    );
  }

  const remaining = headers.get("x-ratelimit-remaining");
  const isRateLimited =
    status === 429 ||
    (status === 403 &&
      (remaining === "0" || /rate limit|secondary rate|abuse/i.test(apiMessage)));

  if (isRateLimited) {
    const resetNote = formatResetTime(headers);
    const tokenHint = hasToken
      ? "Wait until the rate-limit window resets or use a token with higher quota."
      : "Set the optional GITHUB_TOKEN environment variable to raise the GitHub API rate limit from 60 to 5,000 requests/hour.";
    return new Error(
      `GitHub API rate limit exceeded (HTTP ${status}) while fetching ${context}.${resetNote} ${tokenHint}`
    );
  }

  if (status === 403) {
    return new Error(
      `GitHub API access forbidden (HTTP 403) for ${context}${apiMessage ? `: ${apiMessage}` : ""}. If you hit an unauthenticated quota limit, set GITHUB_TOKEN for 5,000 requests/hour.`
    );
  }

  if (status === 422) {
    return new Error(
      `GitHub API rejected the request (HTTP 422) for ${context}${apiMessage ? `: ${apiMessage}` : ""}.`
    );
  }

  return new Error(
    `GitHub API request failed (HTTP ${status}) for ${context}${apiMessage ? `: ${apiMessage}` : ""}.`
  );
}

function isAbortError(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return err instanceof Error && (err.name === "AbortError" || /abort/i.test(err.message));
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onAbort?: () => void
): Promise<T> {
  if (signal.aborted) {
    onAbort?.();
    const err = new Error("The operation was aborted.");
    err.name = "AbortError";
    return Promise.reject(err);
  }
  return new Promise<T>((resolve, reject) => {
    const handleAbort = () => {
      onAbort?.();
      const err = new Error("The operation was aborted.");
      err.name = "AbortError";
      reject(err);
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", handleAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", handleAbort);
        reject(err);
      }
    );
  });
}

async function readResponseTextWithAbort(
  response: Response,
  signal: AbortSignal
): Promise<string> {
  if (!response.body || typeof response.body.getReader !== "function") {
    return raceWithAbort(response.text(), signal);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = "";

  const handleAbort = () => {
    void reader.cancel().catch(() => {});
  };

  if (signal.aborted) {
    await reader.cancel().catch(() => {});
    const err = new Error("The operation was aborted.");
    err.name = "AbortError";
    throw err;
  }

  signal.addEventListener("abort", handleAbort, { once: true });
  try {
    while (true) {
      const { done, value } = await raceWithAbort(reader.read(), signal, handleAbort);
      if (done) break;
      if (value) {
        result += decoder.decode(value, { stream: true });
      }
    }
    result += decoder.decode();
    return result;
  } catch (err) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
    }
    throw err;
  } finally {
    signal.removeEventListener("abort", handleAbort);
    try {
      reader.releaseLock();
    } catch {
      // Ignore if stream is already closed or errored
    }
  }
}

async function fetchGitHubJson<T>(
  url: string,
  context: string,
  opts: {
    headers: Record<string, string>;
    timeoutMs: number;
    fetchImpl: typeof fetch;
    hasToken: boolean;
    allowNotFoundOrError?: boolean;
  }
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    let response: Response;
    try {
      response = await opts.fetchImpl(url, {
        method: "GET",
        headers: opts.headers,
        signal: controller.signal,
      });
    } catch (err) {
      if (opts.allowNotFoundOrError) {
        return null;
      }
      if (isAbortError(err, controller.signal)) {
        throw new Error(`GitHub API request timed out after ${opts.timeoutMs}ms (${context}).`);
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`GitHub API network error while fetching ${context}: ${detail}`);
    }

    if (!response.ok) {
      if (opts.allowNotFoundOrError) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      let bodyText = "";
      try {
        bodyText = await readResponseTextWithAbort(response, controller.signal);
      } catch (err) {
        if (isAbortError(err, controller.signal)) {
          throw new Error(`GitHub API request timed out after ${opts.timeoutMs}ms (${context}).`);
        }
        bodyText = "";
      }
      throw buildGitHubHttpError(
        response.status,
        bodyText,
        response.headers,
        context,
        opts.hasToken
      );
    }

    let rawJsonText: string;
    try {
      rawJsonText = await readResponseTextWithAbort(response, controller.signal);
    } catch (err) {
      if (opts.allowNotFoundOrError) {
        return null;
      }
      if (isAbortError(err, controller.signal)) {
        throw new Error(`GitHub API request timed out after ${opts.timeoutMs}ms (${context}).`);
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`GitHub API network error while reading ${context}: ${detail}`);
    }

    try {
      return JSON.parse(rawJsonText) as T;
    } catch {
      if (opts.allowNotFoundOrError) {
        return null;
      }
      throw new Error(`GitHub API returned malformed JSON for ${context}.`);
    }
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safely decodes a GitHub `/license` base64 payload, truncating strictly to 16KB
 * so oversized license files cannot bloat memory while still capturing full license
 * headers, BSL-1.1 / SSPL / Fair-Code terms, and dual/component-scoped notices.
 */
function decodeBase64LicenseText(content: string | null | undefined, encoding?: string | null): string | null {
  if (typeof content !== "string" || !content.trim()) {
    return null;
  }
  const enc = (encoding ?? "base64").trim().toLowerCase();
  if (enc !== "base64") {
    const truncated = Buffer.from(content, "utf8").subarray(0, MAX_LICENSE_TEXT_BYTES).toString("utf8");
    return truncated.replace(/\uFFFD+$/, "").trim() || null;
  }

  const compact = content.replace(/\s+/g, "");
  if (!compact) return null;

  // 4 base64 chars decode to 3 bytes; take enough complete 4-char blocks to cover 16KB
  const maxBase64Chars = Math.ceil(MAX_LICENSE_TEXT_BYTES / 3) * 4;
  const bounded =
    compact.length > maxBase64Chars
      ? compact.slice(0, maxBase64Chars - (maxBase64Chars % 4))
      : compact;

  const decodedBytes = Buffer.from(bounded, "base64").subarray(0, MAX_LICENSE_TEXT_BYTES);
  const text = decodedBytes.toString("utf8").replace(/\uFFFD+$/, "").trim();
  return text || null;
}

function normalizeSpdxId(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed || null;
}

function sanitizeNonNegativeInt(raw: unknown): number {
  const n = Number(raw ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function mapRepoItemToTelemetry(
  repoData: GitHubRepoApiResponse,
  fallbackOwner: string,
  fallbackName: string
): GitHubRepoTelemetry {
  const owner = (repoData.owner?.login ?? "").trim() || fallbackOwner;
  const name = (repoData.name ?? "").trim() || fallbackName;
  const fullName = (repoData.full_name ?? "").trim() || `${owner}/${name}`;
  const htmlUrl = (repoData.html_url ?? "").trim() || `https://github.com/${owner}/${name}`;

  const topics = Array.isArray(repoData.topics)
    ? repoData.topics.map((t) => String(t ?? "").trim()).filter(Boolean)
    : [];

  return {
    fullName,
    owner,
    name,
    htmlUrl,
    description: typeof repoData.description === "string" ? repoData.description.trim() : "",
    language:
      typeof repoData.language === "string" && repoData.language.trim()
        ? repoData.language.trim()
        : null,
    topics,
    stars: sanitizeNonNegativeInt(repoData.stargazers_count),
    forks: sanitizeNonNegativeInt(repoData.forks_count),
    openIssues: sanitizeNonNegativeInt(repoData.open_issues_count),
    archived: Boolean(repoData.archived),
    disabled: Boolean(repoData.disabled),
    defaultBranch:
      typeof repoData.default_branch === "string" && repoData.default_branch.trim()
        ? repoData.default_branch.trim()
        : "main",
    createdAt: typeof repoData.created_at === "string" ? repoData.created_at : "",
    pushedAt: typeof repoData.pushed_at === "string" ? repoData.pushed_at : "",
    updatedAt: typeof repoData.updated_at === "string" ? repoData.updated_at : "",
    spdxId: normalizeSpdxId(repoData.license?.spdx_id),
    licenseName: normalizeSpdxId(repoData.license?.name),
    licenseText: null,
    latestReleaseTag: null,
    latestReleaseAt: null,
    releaseCount90d: 0,
  };
}

/**
 * Fetches live repository metadata, recent releases, and best-effort decoded LICENSE text
 * directly from the official GitHub REST API (`https://api.github.com`).
 */
export async function fetchGitHubRepoTelemetry(
  repo: string,
  options?: GitHubClientOptions
): Promise<GitHubRepoTelemetry> {
  const { owner, name } = parseRepoSlug(repo);
  const baseUrl = resolveApiBaseUrl(options?.apiBaseUrl);
  const token = resolveToken(options);
  const timeoutMs = resolveTimeoutMs(options);
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const headers = buildGitHubHeaders(token);

  const encodedOwner = encodeURIComponent(owner);
  const encodedName = encodeURIComponent(name);
  const slugLabel = `${owner}/${name}`;

  const repoData = await fetchGitHubJson<GitHubRepoApiResponse>(
    `${baseUrl}/repos/${encodedOwner}/${encodedName}`,
    `repository "${slugLabel}"`,
    {
      headers,
      timeoutMs,
      fetchImpl,
      hasToken: Boolean(token),
    }
  );

  if (!repoData) {
    throw new Error(`GitHub repository "${slugLabel}" returned an empty response.`);
  }

  const telemetry = mapRepoItemToTelemetry(repoData, owner, name);

  // Fetch recent releases and raw LICENSE text in parallel (best-effort so missing
  // releases/license endpoints never fail the repository health report).
  const [releasesData, licenseData] = await Promise.all([
    fetchGitHubJson<GitHubReleaseApiItem[]>(
      `${baseUrl}/repos/${encodedOwner}/${encodedName}/releases?per_page=10`,
      `releases for "${slugLabel}"`,
      {
        headers,
        timeoutMs,
        fetchImpl,
        hasToken: Boolean(token),
        allowNotFoundOrError: true,
      }
    ),
    fetchGitHubJson<GitHubLicenseFileApiResponse>(
      `${baseUrl}/repos/${encodedOwner}/${encodedName}/license`,
      `license for "${slugLabel}"`,
      {
        headers,
        timeoutMs,
        fetchImpl,
        hasToken: Boolean(token),
        allowNotFoundOrError: true,
      }
    ),
  ]);

  if (Array.isArray(releasesData) && releasesData.length > 0) {
    const published = releasesData.filter((item) => item && !item.draft);
    const stable = published.filter((item) => !item.prerelease);
    const latest = stable[0] ?? published[0] ?? null;

    if (latest) {
      const tag = (latest.tag_name ?? latest.name ?? "").trim();
      const publishedAt = (latest.published_at ?? latest.created_at ?? "").trim();
      telemetry.latestReleaseTag = tag || null;
      telemetry.latestReleaseAt = publishedAt || null;
    }

    const cutoffMs = Date.now() - 90 * 86_400_000;
    let count90d = 0;
    for (const rel of published) {
      const ts = (rel.published_at ?? rel.created_at ?? "").trim();
      if (!ts) continue;
      const ms = Date.parse(ts);
      if (!Number.isNaN(ms) && ms >= cutoffMs) {
        count90d += 1;
      }
    }
    telemetry.releaseCount90d = count90d;
  }

  if (licenseData) {
    telemetry.licenseText = decodeBase64LicenseText(licenseData.content, licenseData.encoding);
    if (!telemetry.spdxId) {
      telemetry.spdxId = normalizeSpdxId(licenseData.license?.spdx_id);
    }
    if (!telemetry.licenseName) {
      telemetry.licenseName = normalizeSpdxId(licenseData.license?.name);
    }

    // Only follow explicit in-repo secondary license file references when declared in root LICENSE
    // (standard single-LICENSE repos incur zero extra GitHub API calls).
    const refPaths = telemetry.licenseText ? extractReferencedLicensePaths(telemetry.licenseText) : [];
    if (refPaths.length > 0) {
      const refResults = await Promise.all(
        refPaths.slice(0, 3).map(async (relPath): Promise<ReferencedLicenseInput> => {
          const encodedPath = relPath.split("/").map(encodeURIComponent).join("/");
          const refFile = await fetchGitHubJson<GitHubLicenseFileApiResponse>(
            `${baseUrl}/repos/${encodedOwner}/${encodedName}/contents/${encodedPath}`,
            `referenced license "${relPath}" for "${slugLabel}"`,
            {
              headers,
              timeoutMs,
              fetchImpl,
              hasToken: Boolean(token),
              allowNotFoundOrError: true,
            }
          );
          const decoded = refFile
            ? decodeBase64LicenseText(refFile.content, refFile.encoding)
            : null;
          return {
            path: relPath,
            text: decoded,
            status: decoded ? "fetched" : "not_found",
          };
        })
      );
      telemetry.referencedLicenses = refResults;
    }
  }

  return telemetry;
}

function formatLanguageQualifier(language: string): string {
  const clean = language.trim().replace(/[\r\n"']/g, "");
  if (!clean) return "";
  return /\s/.test(clean) ? `language:"${clean}"` : `language:${clean}`;
}

/**
 * Searches public repositories directly via the official GitHub REST Search API
 * (`GET /search/repositories`), clamping `limit` to 1..20 and excluding archived repos by default.
 */
export async function searchGitHubRepos(
  params: GitHubSearchParams,
  options?: GitHubClientOptions
): Promise<GitHubRepoTelemetry[]> {
  const rawQuery = typeof params?.query === "string" ? params.query.trim() : "";
  if (!rawQuery) {
    throw new Error("Search query cannot be empty.");
  }

  const baseUrl = resolveApiBaseUrl(options?.apiBaseUrl);
  const token = resolveToken(options);
  const timeoutMs = resolveTimeoutMs(options);
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const headers = buildGitHubHeaders(token);

  const rawLimit =
    typeof params.limit === "number" && Number.isFinite(params.limit) ? params.limit : 10;
  const limit = Math.max(1, Math.min(20, Math.floor(rawLimit)));

  const queryParts: string[] = [rawQuery];

  if (!/\barchived:/i.test(rawQuery)) {
    queryParts.push("archived:false");
  }

  if (params.language && !/\blanguage:/i.test(rawQuery)) {
    const langQual = formatLanguageQualifier(params.language);
    if (langQual) {
      queryParts.push(langQual);
    }
  }

  if (
    typeof params.minStars === "number" &&
    Number.isFinite(params.minStars) &&
    params.minStars > 0 &&
    !/\bstars:/i.test(rawQuery)
  ) {
    queryParts.push(`stars:>=${Math.floor(params.minStars)}`);
  }

  if (
    typeof params.pushedWithinDays === "number" &&
    Number.isFinite(params.pushedWithinDays) &&
    params.pushedWithinDays > 0 &&
    !/\bpushed:/i.test(rawQuery)
  ) {
    const cutoffDate = new Date(
      Date.now() - Math.floor(params.pushedWithinDays) * 86_400_000
    )
      .toISOString()
      .slice(0, 10);
    queryParts.push(`pushed:>=${cutoffDate}`);
  }

  const sort = params.sort === "updated" ? "updated" : "stars";
  const searchUrl = new URL(`${baseUrl}/search/repositories`);
  searchUrl.searchParams.set("q", queryParts.join(" "));
  searchUrl.searchParams.set("sort", sort);
  searchUrl.searchParams.set("order", "desc");
  searchUrl.searchParams.set("per_page", String(limit));

  const payload = await fetchGitHubJson<GitHubSearchApiResponse>(
    searchUrl.toString(),
    `repository search "${rawQuery}"`,
    {
      headers,
      timeoutMs,
      fetchImpl,
      hasToken: Boolean(token),
    }
  );

  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items.slice(0, limit).map((item) => {
    const fallbackParts = (item.full_name ?? "unknown/unknown").split("/");
    return mapRepoItemToTelemetry(
      item,
      fallbackParts[0] || "unknown",
      fallbackParts[1] || "unknown"
    );
  });
}
