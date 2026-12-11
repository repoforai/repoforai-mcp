import * as fs from "node:fs/promises";
import * as path from "node:path";
import { auditSpdxLicense, type LicenseAuditResult, type LicenseCategory } from "./spdx.js";

export interface DependencyFinding {
  name: string;
  version?: string;
  ecosystem: string;
  sourceFile: string;
  license: LicenseAuditResult;
}

export interface LocalScanResult {
  rootPath: string;
  projectLicense: LicenseAuditResult | null;
  projectLicenseFile: string | null;
  scannedFiles: string[];
  dependencies: DependencyFinding[];
  summary: {
    total: number;
    commercialFriendly: number;
    weakCopyleft: number;
    copyleft: number;
    sourceAvailable: number;
    unknown: number;
  };
  warnings: string[];
}

const DEFAULT_MAX_DEPENDENCIES = 200;
const HARD_MAX_DEPENDENCIES = 500;
const MAX_LICENSE_BYTES = 128 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_LOCKFILE_BYTES = 16 * 1024 * 1024;

const ROOT_LICENSE_CANDIDATES = [
  "license",
  "license.md",
  "license.txt",
  "licence",
  "licence.md",
  "licence.txt",
  "copying",
  "copying.md",
  "copying.txt",
] as const;

const SAFE_NPM_PKG_RE = /^(?:@[a-zA-Z0-9._-]+\/)?[a-zA-Z0-9._-]+$/;

function isPathWithinRoot(rootRealPath: string, candidatePath: string): boolean {
  const rel = path.relative(rootRealPath, candidatePath);
  if (!rel) return false;
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return false;
  }
  return true;
}

function isSafeRelativeSubpath(relativePath: string): boolean {
  if (!relativePath || relativePath.includes("\0") || path.isAbsolute(relativePath)) {
    return false;
  }
  const segments = relativePath.split(/[\\/]+/);
  return segments.every((seg) => seg !== "..");
}

function isSafeNpmPackageName(pkgName: string): boolean {
  if (!SAFE_NPM_PKG_RE.test(pkgName)) return false;
  const parts = pkgName.split("/");
  return parts.every((seg) => seg !== "." && seg !== ".." && seg.length > 0);
}

async function readBoundedUtf8(filePath: string, maxBytes: number): Promise<string> {
  const fh = await fs.open(filePath, "r");
  try {
    const stat = await fh.stat();
    const toRead = Math.min(stat.size, maxBytes);
    if (toRead <= 0) return "";
    const buf = Buffer.allocUnsafe(toRead);
    let offset = 0;
    while (offset < toRead) {
      const { bytesRead } = await fh.read(buf, offset, toRead - offset, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset).toString("utf8");
  } finally {
    await fh.close();
  }
}

async function safeReadFileWithinRoot(
  rootRealPath: string,
  relativePath: string,
  maxBytes: number,
  warnings: string[]
): Promise<{ content: string; truncated: boolean } | null> {
  if (!isSafeRelativeSubpath(relativePath)) {
    warnings.push(`Skipped unsafe relative path outside project root: ${relativePath}`);
    return null;
  }

  const candidate = path.resolve(rootRealPath, relativePath);
  if (!isPathWithinRoot(rootRealPath, candidate)) {
    warnings.push(`Skipped path escaping project root: ${relativePath}`);
    return null;
  }

  let realTarget: string;
  try {
    realTarget = await fs.realpath(candidate);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return null;
    }
    return null;
  }

  if (!isPathWithinRoot(rootRealPath, realTarget)) {
    warnings.push(`Skipped symlink escaping project root: ${relativePath}`);
    return null;
  }

  try {
    const stat = await fs.stat(realTarget);
    if (!stat.isFile()) return null;
    const content = await readBoundedUtf8(realTarget, maxBytes);
    return { content, truncated: stat.size > maxBytes };
  } catch {
    return null;
  }
}

function findEntryCaseInsensitive(
  entries: string[],
  candidates: readonly string[]
): string | null {
  const lowerMap = new Map<string, string>();
  for (const entry of entries) {
    const lower = entry.toLowerCase();
    if (!lowerMap.has(lower)) {
      lowerMap.set(lower, entry);
    }
  }
  for (const candidate of candidates) {
    const match = lowerMap.get(candidate);
    if (match) return match;
  }
  return null;
}

function extractNpmLicenseField(pkg: Record<string, unknown>): string | null {
  const rawLicense = pkg.license;
  if (typeof rawLicense === "string" && rawLicense.trim()) {
    return rawLicense.trim();
  }
  if (rawLicense && typeof rawLicense === "object" && !Array.isArray(rawLicense)) {
    const typeVal = (rawLicense as Record<string, unknown>).type;
    if (typeof typeVal === "string" && typeVal.trim()) {
      return typeVal.trim();
    }
  }
  const rawLicenses = pkg.licenses;
  if (Array.isArray(rawLicenses)) {
    const types = rawLicenses
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const t = (item as Record<string, unknown>).type;
          return typeof t === "string" ? t.trim() : "";
        }
        return "";
      })
      .filter(Boolean);
    if (types.length > 0) {
      return types.join(" OR ");
    }
  }
  return null;
}

function buildUnknownDependencyAudit(note: string): LicenseAuditResult {
  return {
    spdxId: null,
    detectedIds: [],
    category: "unknown",
    commercialFriendly: false,
    score: 6,
    verdict: "Unknown / Local Metadata Unavailable",
    summary: note,
    obligations: [
      "Install dependencies locally or inspect the upstream package repository to verify its license.",
    ],
    warnings: [note],
    dualOrComponentScoped: false,
  };
}

function shouldInspectInstalledLicenseFile(spdxId: string | null): boolean {
  if (!spdxId) return true;
  const upper = spdxId.trim().toUpperCase();
  return (
    !upper ||
    upper === "NOASSERTION" ||
    upper === "OTHER" ||
    upper === "NONE" ||
    upper.startsWith("SEE LICENSE IN") ||
    upper.startsWith("SEE LICENCE IN")
  );
}

async function readInstalledNpmLicenseText(
  rootRealPath: string,
  pkgRelDir: string,
  warnings: string[]
): Promise<string | null> {
  const candidateDir = path.resolve(rootRealPath, pkgRelDir);
  if (!isPathWithinRoot(rootRealPath, candidateDir)) return null;

  let realDir: string;
  try {
    realDir = await fs.realpath(candidateDir);
  } catch {
    return null;
  }
  if (!isPathWithinRoot(rootRealPath, realDir)) {
    warnings.push(`Skipped symlinked node_modules directory escaping root: ${pkgRelDir}`);
    return null;
  }

  let entries: string[];
  try {
    entries = await fs.readdir(realDir);
  } catch {
    return null;
  }

  const licFile = findEntryCaseInsensitive(entries, ROOT_LICENSE_CANDIDATES);
  if (!licFile) return null;

  const read = await safeReadFileWithinRoot(
    rootRealPath,
    path.join(pkgRelDir, licFile),
    32 * 1024,
    warnings
  );
  return read ? read.content : null;
}

interface LockfilePkgMeta {
  version?: string;
  license?: string;
}

function parsePackageLockMap(rawJson: string): Map<string, LockfilePkgMeta> {
  const map = new Map<string, LockfilePkgMeta>();
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;

  if (parsed.packages && typeof parsed.packages === "object" && !Array.isArray(parsed.packages)) {
    const packages = parsed.packages as Record<string, unknown>;
    for (const [key, val] of Object.entries(packages)) {
      if (!key.startsWith("node_modules/") || !val || typeof val !== "object" || Array.isArray(val)) {
        continue;
      }
      // Prefer top-level node_modules/<pkg> entries over nested copies
      const pkgName = key.slice("node_modules/".length);
      if (pkgName.includes("node_modules/")) continue;
      const rec = val as Record<string, unknown>;
      const version = typeof rec.version === "string" ? rec.version.trim() : undefined;
      const license = extractNpmLicenseField(rec) ?? undefined;
      map.set(pkgName, { version, license });
    }
  }

  if (
    map.size === 0 &&
    parsed.dependencies &&
    typeof parsed.dependencies === "object" &&
    !Array.isArray(parsed.dependencies)
  ) {
    for (const [pkgName, val] of Object.entries(parsed.dependencies as Record<string, unknown>)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const rec = val as Record<string, unknown>;
      const version = typeof rec.version === "string" ? rec.version.trim() : undefined;
      map.set(pkgName, { version });
    }
  }

  return map;
}

// --- Lightweight Zero-Dep TOML Helpers (pyproject.toml & Cargo.toml) ---

function stripTomlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble && ch === "\\") {
      escaped = true;
      continue;
    }
    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

function unquoteTomlString(raw: string): string | null {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1);
  }
  return null;
}

function extractInlineTableField(inlineVal: string, fieldName: string): string | null {
  const re = new RegExp(`(?:^|[{,\\s])${fieldName}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|'[^']*')`);
  const match = inlineVal.match(re);
  if (!match) return null;
  return unquoteTomlString(match[1]);
}

function extractTomlStringArrayItems(rawArrayBody: string): string[] {
  const items: string[] = [];
  const re = /"(?:[^"\\]|\\.)*"|'[^']*'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawArrayBody)) !== null) {
    const unquoted = unquoteTomlString(m[0]);
    if (unquoted && unquoted.trim()) {
      items.push(unquoted.trim());
    }
  }
  return items;
}

function parsePep508Requirement(spec: string): { name: string; version?: string } | null {
  // Drop environment markers after ';'
  const withoutMarker = spec.split(";")[0]?.trim() ?? "";
  if (!withoutMarker) return null;
  // Direct URL syntax: pkg @ https://...
  const atMatch = withoutMarker.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*@\s*(.+)$/);
  if (atMatch) {
    return { name: atMatch[1], version: atMatch[2].trim() };
  }
  const m = withoutMarker.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*(.*)$/);
  if (!m) return null;
  const name = m[1];
  const version = m[2].trim() || undefined;
  return { name, version };
}

interface ParsedPyproject {
  projectLicenseSpdx: string | null;
  projectLicenseFileRef: string | null;
  dependencies: Array<{ name: string; version?: string }>;
}

function parsePyprojectToml(
  content: string,
  includeDevDependencies: boolean
): ParsedPyproject {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let currentSection = "";
  let projectLicenseSpdx: string | null = null;
  let projectLicenseFileRef: string | null = null;
  const dependencies: Array<{ name: string; version?: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const clean = stripTomlComment(lines[i]).trim();
    if (!clean) continue;

    const sectionMatch = clean.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      continue;
    }

    const kvMatch = clean.match(/^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*=\s*(.*)$/);
    if (!kvMatch) continue;

    const rawKey = kvMatch[1].trim();
    const key = unquoteTomlString(rawKey) ?? rawKey;
    let value = kvMatch[2].trim();

    // Collect multi-line array values cleanly
    if (value.startsWith("[") && !value.includes("]")) {
      const parts = [value];
      while (i + 1 < lines.length) {
        i++;
        const nextClean = stripTomlComment(lines[i]).trim();
        parts.push(nextClean);
        if (nextClean.includes("]")) break;
      }
      value = parts.join(" ");
    }

    // Collect multi-line inline tables cleanly
    if (value.startsWith("{") && !value.includes("}")) {
      const parts = [value];
      while (i + 1 < lines.length) {
        i++;
        const nextClean = stripTomlComment(lines[i]).trim();
        parts.push(nextClean);
        if (nextClean.includes("}")) break;
      }
      value = parts.join(" ");
    }

    if (currentSection === "project") {
      if (key === "license") {
        const direct = unquoteTomlString(value);
        if (direct) {
          projectLicenseSpdx = direct;
        } else if (value.startsWith("{")) {
          const textField = extractInlineTableField(value, "text");
          const fileField = extractInlineTableField(value, "file");
          if (textField) projectLicenseSpdx = textField;
          if (fileField) projectLicenseFileRef = fileField;
        }
      } else if (key === "dependencies" && value.startsWith("[")) {
        for (const item of extractTomlStringArrayItems(value)) {
          const parsed = parsePep508Requirement(item);
          if (parsed) dependencies.push(parsed);
        }
      }
    } else if (currentSection === "project.license") {
      if (key === "text") {
        const v = unquoteTomlString(value);
        if (v) projectLicenseSpdx = v;
      } else if (key === "file") {
        const v = unquoteTomlString(value);
        if (v) projectLicenseFileRef = v;
      }
    } else if (currentSection === "project.optional-dependencies" && includeDevDependencies) {
      if (value.startsWith("[")) {
        for (const item of extractTomlStringArrayItems(value)) {
          const parsed = parsePep508Requirement(item);
          if (parsed) dependencies.push(parsed);
        }
      }
    } else if (currentSection === "tool.poetry") {
      if (key === "license" && !projectLicenseSpdx) {
        const direct = unquoteTomlString(value);
        if (direct) projectLicenseSpdx = direct;
      }
    } else if (
      currentSection === "tool.poetry.dependencies" ||
      (includeDevDependencies &&
        (currentSection === "tool.poetry.dev-dependencies" ||
          currentSection === "tool.poetry.group.dev.dependencies"))
    ) {
      if (key.toLowerCase() === "python") continue;
      const directVer = unquoteTomlString(value);
      const inlineVer = value.startsWith("{") ? extractInlineTableField(value, "version") : null;
      dependencies.push({ name: key, version: directVer ?? inlineVer ?? undefined });
    }
  }

  return { projectLicenseSpdx, projectLicenseFileRef, dependencies };
}

interface ParsedCargoDep {
  name: string;
  version?: string;
  localPath?: string;
}

interface ParsedCargoToml {
  packageLicenseSpdx: string | null;
  packageLicenseFileRef: string | null;
  dependencies: ParsedCargoDep[];
}

function parseCargoToml(
  content: string,
  includeDevDependencies: boolean
): ParsedCargoToml {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  let currentSection = "";
  let packageLicenseSpdx: string | null = null;
  let packageLicenseFileRef: string | null = null;
  const depMap = new Map<string, ParsedCargoDep>();

  for (let i = 0; i < lines.length; i++) {
    const clean = stripTomlComment(lines[i]).trim();
    if (!clean) continue;

    const sectionMatch = clean.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      const subDepMatch = currentSection.match(/^(dependencies|dev-dependencies)\.([A-Za-z0-9_-]+)$/);
      if (subDepMatch) {
        const isDev = subDepMatch[1] === "dev-dependencies";
        if (!isDev || includeDevDependencies) {
          const depName = subDepMatch[2];
          if (!depMap.has(depName)) {
            depMap.set(depName, { name: depName });
          }
        }
      }
      continue;
    }

    const kvMatch = clean.match(/^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*=\s*(.*)$/);
    if (!kvMatch) continue;

    const rawKey = kvMatch[1].trim();
    const key = unquoteTomlString(rawKey) ?? rawKey;
    let value = kvMatch[2].trim();

    if (value.startsWith("{") && !value.includes("}")) {
      const parts = [value];
      while (i + 1 < lines.length) {
        i++;
        const nextClean = stripTomlComment(lines[i]).trim();
        parts.push(nextClean);
        if (nextClean.includes("}")) break;
      }
      value = parts.join(" ");
    }

    if (currentSection === "package" || currentSection === "workspace.package") {
      if (key === "license" && !packageLicenseSpdx) {
        const v = unquoteTomlString(value);
        if (v) packageLicenseSpdx = v;
      } else if (key === "license-file" && !packageLicenseFileRef) {
        const v = unquoteTomlString(value);
        if (v) packageLicenseFileRef = v;
      }
    } else if (
      currentSection === "dependencies" ||
      (includeDevDependencies && currentSection === "dev-dependencies")
    ) {
      const directVer = unquoteTomlString(value);
      const inlineVer = value.startsWith("{") ? extractInlineTableField(value, "version") : null;
      const inlinePath = value.startsWith("{") ? extractInlineTableField(value, "path") : null;
      if (!depMap.has(key)) {
        depMap.set(key, {
          name: key,
          version: directVer ?? inlineVer ?? undefined,
          localPath: inlinePath ?? undefined,
        });
      }
    } else {
      const subDepMatch = currentSection.match(/^(dependencies|dev-dependencies)\.([A-Za-z0-9_-]+)$/);
      if (subDepMatch) {
        const isDev = subDepMatch[1] === "dev-dependencies";
        if (!isDev || includeDevDependencies) {
          const entry = depMap.get(subDepMatch[2]) ?? { name: subDepMatch[2] };
          if (key === "version") {
            entry.version = unquoteTomlString(value) ?? entry.version;
          } else if (key === "path") {
            entry.localPath = unquoteTomlString(value) ?? entry.localPath;
          }
          depMap.set(subDepMatch[2], entry);
        }
      }
    }
  }

  return {
    packageLicenseSpdx,
    packageLicenseFileRef,
    dependencies: Array.from(depMap.values()),
  };
}

function parseGoMod(content: string): Array<{ name: string; version?: string }> {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const deps: Array<{ name: string; version?: string }> = [];
  let inRequireBlock = false;

  for (const rawLine of lines) {
    const noComment = rawLine.replace(/\/\/.*$/, "").trim();
    if (!noComment) continue;

    if (inRequireBlock) {
      if (noComment === ")") {
        inRequireBlock = false;
        continue;
      }
      const m = noComment.match(/^("[^"]+"|[^\s]+)\s+([^\s]+)$/);
      if (m) {
        const name = m[1].replace(/^"|"$/g, "");
        deps.push({ name, version: m[2] });
      }
      continue;
    }

    if (/^require\s*\($/.test(noComment)) {
      inRequireBlock = true;
      continue;
    }

    const single = noComment.match(/^require\s+("[^"]+"|[^\s]+)\s+([^\s]+)$/);
    if (single) {
      const name = single[1].replace(/^"|"$/g, "");
      deps.push({ name, version: single[2] });
    }
  }

  return deps;
}

/**
 * Read-only local project license & dependency scanner (zero network calls).
 * Enforces safe root containment (blocking path traversal and symlink escapes) and bounded scans.
 */
export async function scanLocalProject(options: {
  projectPath: string;
  includeDevDependencies?: boolean;
  maxDependencies?: number;
}): Promise<LocalScanResult> {
  const rawProjectPath = typeof options?.projectPath === "string" ? options.projectPath.trim() : "";
  if (!rawProjectPath || rawProjectPath.includes("\0")) {
    throw new Error("Invalid projectPath: must be a non-empty directory path.");
  }

  const resolvedInput = path.resolve(rawProjectPath);
  let inputStat;
  try {
    inputStat = await fs.stat(resolvedInput);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      throw new Error(`Project path does not exist: ${resolvedInput}`);
    }
    throw new Error(`Unable to access project path (${code ?? "error"}): ${resolvedInput}`);
  }
  if (!inputStat.isDirectory()) {
    throw new Error(`Project path is not a directory: ${resolvedInput}`);
  }

  const rootRealPath = await fs.realpath(resolvedInput);
  const includeDev = Boolean(options.includeDevDependencies);

  const warnings: string[] = [];
  let maxDeps = DEFAULT_MAX_DEPENDENCIES;
  if (typeof options.maxDependencies === "number" && Number.isFinite(options.maxDependencies)) {
    const requested = Math.floor(options.maxDependencies);
    if (requested > HARD_MAX_DEPENDENCIES) {
      maxDeps = HARD_MAX_DEPENDENCIES;
      warnings.push(
        `Requested maxDependencies (${requested}) exceeds safety cap; clamped to ${HARD_MAX_DEPENDENCIES}.`
      );
    } else if (requested >= 1) {
      maxDeps = requested;
    }
  }

  const rootEntries = await fs.readdir(rootRealPath);
  const scannedFiles: string[] = [];
  const dependencies: DependencyFinding[] = [];
  const seenDepKeys = new Set<string>();
  let totalDiscovered = 0;
  let capped = false;

  const tryPushDependency = (finding: DependencyFinding): boolean => {
    const dedupeKey = `${finding.ecosystem}:${finding.name}`;
    if (seenDepKeys.has(dedupeKey)) return false;
    seenDepKeys.add(dedupeKey);
    totalDiscovered += 1;
    if (dependencies.length >= maxDeps) {
      capped = true;
      return false;
    }
    dependencies.push(finding);
    return true;
  };

  // 1. Detect root LICENSE / LICENSE.md / LICENSE.txt / COPYING
  let projectLicenseFile: string | null = null;
  let rootLicenseText: string | null = null;
  const matchedLicenseEntry = findEntryCaseInsensitive(rootEntries, ROOT_LICENSE_CANDIDATES);
  if (matchedLicenseEntry) {
    const readLic = await safeReadFileWithinRoot(
      rootRealPath,
      matchedLicenseEntry,
      MAX_LICENSE_BYTES,
      warnings
    );
    if (readLic) {
      projectLicenseFile = matchedLicenseEntry;
      rootLicenseText = readLic.content;
      scannedFiles.push(matchedLicenseEntry);
    }
  }

  let manifestProjectSpdx: string | null = null;
  let manifestLicenseFileRef: string | null = null;

  // 2. Parse package.json + package-lock.json + node_modules
  if (rootEntries.includes("package.json")) {
    const pkgRead = await safeReadFileWithinRoot(
      rootRealPath,
      "package.json",
      MAX_MANIFEST_BYTES,
      warnings
    );
    if (pkgRead) {
      scannedFiles.push("package.json");
      try {
        const pkg = JSON.parse(pkgRead.content) as Record<string, unknown>;
        const pkgLic = extractNpmLicenseField(pkg);
        if (pkgLic && !manifestProjectSpdx) {
          manifestProjectSpdx = pkgLic;
        }

        // Load package-lock.json if present for fallback version/license resolution
        let lockMap = new Map<string, LockfilePkgMeta>();
        if (rootEntries.includes("package-lock.json")) {
          const lockRead = await safeReadFileWithinRoot(
            rootRealPath,
            "package-lock.json",
            MAX_LOCKFILE_BYTES,
            warnings
          );
          if (lockRead && !lockRead.truncated) {
            scannedFiles.push("package-lock.json");
            try {
              lockMap = parsePackageLockMap(lockRead.content);
            } catch {
              warnings.push("Failed to parse package-lock.json; skipped lockfile metadata.");
            }
          } else if (lockRead?.truncated) {
            warnings.push(
              "Skipped package-lock.json because it exceeded the 16MB local read safety cap."
            );
          }
        }

        const depEntries: Array<[string, string]> = [];
        if (pkg.dependencies && typeof pkg.dependencies === "object" && !Array.isArray(pkg.dependencies)) {
          for (const [name, ver] of Object.entries(pkg.dependencies as Record<string, unknown>)) {
            depEntries.push([name, typeof ver === "string" ? ver : ""]);
          }
        }
        if (
          includeDev &&
          pkg.devDependencies &&
          typeof pkg.devDependencies === "object" &&
          !Array.isArray(pkg.devDependencies)
        ) {
          for (const [name, ver] of Object.entries(pkg.devDependencies as Record<string, unknown>)) {
            depEntries.push([name, typeof ver === "string" ? ver : ""]);
          }
        }

        for (const [depName, declaredVersion] of depEntries) {
          const dedupeKey = `npm:${depName}`;
          if (seenDepKeys.has(dedupeKey)) continue;

          if (dependencies.length >= maxDeps) {
            seenDepKeys.add(dedupeKey);
            totalDiscovered += 1;
            capped = true;
            continue;
          }

          let resolvedVersion: string | undefined = declaredVersion || undefined;
          let resolvedSpdx: string | null = null;
          let installedLicenseText: string | null = null;
          let sourceFile = "package.json";

          const lockMeta = lockMap.get(depName);
          if (lockMeta?.version) {
            resolvedVersion = lockMeta.version;
          }

          if (isSafeNpmPackageName(depName)) {
            const nmPkgRelPath = path.join("node_modules", depName, "package.json");
            const nmPkgRead = await safeReadFileWithinRoot(
              rootRealPath,
              nmPkgRelPath,
              MAX_MANIFEST_BYTES,
              warnings
            );
            if (nmPkgRead) {
              try {
                const nmPkg = JSON.parse(nmPkgRead.content) as Record<string, unknown>;
                if (typeof nmPkg.version === "string" && nmPkg.version.trim()) {
                  resolvedVersion = nmPkg.version.trim();
                }
                resolvedSpdx = extractNpmLicenseField(nmPkg);
                sourceFile = nmPkgRelPath.split(path.sep).join("/");
              } catch {
                // Ignore malformed installed package.json and fall back to lockfile
              }

              if (shouldInspectInstalledLicenseFile(resolvedSpdx)) {
                installedLicenseText = await readInstalledNpmLicenseText(
                  rootRealPath,
                  path.join("node_modules", depName),
                  warnings
                );
              }
            }
          } else {
            warnings.push(`Skipped unsafe npm dependency name during node_modules lookup: ${depName}`);
          }

          if (!resolvedSpdx && lockMeta?.license) {
            resolvedSpdx = lockMeta.license;
            if (sourceFile === "package.json") {
              sourceFile = "package-lock.json";
            }
          }

          const license =
            resolvedSpdx || installedLicenseText
              ? auditSpdxLicense({ spdxId: resolvedSpdx, licenseText: installedLicenseText })
              : buildUnknownDependencyAudit(
                  `No local license metadata found for "${depName}" in node_modules or package-lock.json; license was not fabricated.`
                );

          tryPushDependency({
            name: depName,
            version: resolvedVersion,
            ecosystem: "npm",
            sourceFile,
            license,
          });
        }
      } catch {
        warnings.push("Failed to parse package.json; skipped npm manifest.");
      }
    }
  }

  // 3. Parse pyproject.toml
  if (rootEntries.includes("pyproject.toml")) {
    const pyRead = await safeReadFileWithinRoot(
      rootRealPath,
      "pyproject.toml",
      MAX_MANIFEST_BYTES,
      warnings
    );
    if (pyRead) {
      scannedFiles.push("pyproject.toml");
      const parsed = parsePyprojectToml(pyRead.content, includeDev);
      if (parsed.projectLicenseSpdx && !manifestProjectSpdx) {
        manifestProjectSpdx = parsed.projectLicenseSpdx;
      }
      if (parsed.projectLicenseFileRef && !manifestLicenseFileRef) {
        manifestLicenseFileRef = parsed.projectLicenseFileRef;
      }

      for (const dep of parsed.dependencies) {
        tryPushDependency({
          name: dep.name,
          version: dep.version,
          ecosystem: "pypi",
          sourceFile: "pyproject.toml",
          license: buildUnknownDependencyAudit(
            `Declared in pyproject.toml; Python package license metadata for "${dep.name}" is not embedded locally and was not fabricated.`
          ),
        });
      }
    }
  }

  // 4. Parse Cargo.toml
  if (rootEntries.includes("Cargo.toml")) {
    const cargoRead = await safeReadFileWithinRoot(
      rootRealPath,
      "Cargo.toml",
      MAX_MANIFEST_BYTES,
      warnings
    );
    if (cargoRead) {
      scannedFiles.push("Cargo.toml");
      const parsed = parseCargoToml(cargoRead.content, includeDev);
      if (parsed.packageLicenseSpdx && !manifestProjectSpdx) {
        manifestProjectSpdx = parsed.packageLicenseSpdx;
      }
      if (parsed.packageLicenseFileRef && !manifestLicenseFileRef) {
        manifestLicenseFileRef = parsed.packageLicenseFileRef;
      }

      for (const dep of parsed.dependencies) {
        let localDepLicense: LicenseAuditResult | null = null;
        let depSource = "Cargo.toml";
        if (dep.localPath) {
          const localCargoRel = path.join(dep.localPath, "Cargo.toml");
          const localCargoRead = await safeReadFileWithinRoot(
            rootRealPath,
            localCargoRel,
            MAX_MANIFEST_BYTES,
            warnings
          );
          if (localCargoRead) {
            const subParsed = parseCargoToml(localCargoRead.content, false);
            if (subParsed.packageLicenseSpdx) {
              localDepLicense = auditSpdxLicense({ spdxId: subParsed.packageLicenseSpdx });
              depSource = localCargoRel.split(path.sep).join("/");
            }
          }
        }

        tryPushDependency({
          name: dep.name,
          version: dep.version,
          ecosystem: "cargo",
          sourceFile: depSource,
          license:
            localDepLicense ??
            buildUnknownDependencyAudit(
              `Declared in Cargo.toml; Cargo crate license metadata for "${dep.name}" is not embedded locally and was not fabricated.`
            ),
        });
      }
    }
  }

  // 5. Parse go.mod
  if (rootEntries.includes("go.mod")) {
    const goRead = await safeReadFileWithinRoot(
      rootRealPath,
      "go.mod",
      MAX_MANIFEST_BYTES,
      warnings
    );
    if (goRead) {
      scannedFiles.push("go.mod");
      const goDeps = parseGoMod(goRead.content);
      for (const dep of goDeps) {
        tryPushDependency({
          name: dep.name,
          version: dep.version,
          ecosystem: "go",
          sourceFile: "go.mod",
          license: buildUnknownDependencyAudit(
            `Declared in go.mod; Go module license metadata for "${dep.name}" is not embedded locally and was not fabricated.`
          ),
        });
      }
    }
  }

  // If manifest pointed to a specific license file and no root LICENSE file was found yet, read it safely
  if (!rootLicenseText && manifestLicenseFileRef) {
    const refRead = await safeReadFileWithinRoot(
      rootRealPath,
      manifestLicenseFileRef,
      MAX_LICENSE_BYTES,
      warnings
    );
    if (refRead) {
      projectLicenseFile = manifestLicenseFileRef;
      rootLicenseText = refRead.content;
      scannedFiles.push(manifestLicenseFileRef);
    }
  }

  // Compute project-level license audit (cross-checking manifest SPDX + LICENSE text when both exist!)
  let projectLicense: LicenseAuditResult | null = null;
  if (manifestProjectSpdx || rootLicenseText) {
    projectLicense = auditSpdxLicense({
      spdxId: manifestProjectSpdx,
      licenseText: rootLicenseText,
    });
    for (const w of projectLicense.warnings) {
      warnings.push(`Project license: ${w}`);
    }
  } else {
    warnings.push("No root LICENSE file or manifest license declaration found in project root.");
  }

  if (capped) {
    warnings.push(
      `Dependency scan capped at ${maxDeps} dependencies (${totalDiscovered} discovered); raise maxDependencies (up to ${HARD_MAX_DEPENDENCIES}) to inspect more.`
    );
  }

  const summary = {
    total: dependencies.length,
    commercialFriendly: 0,
    weakCopyleft: 0,
    copyleft: 0,
    sourceAvailable: 0,
    unknown: 0,
  };

  for (const dep of dependencies) {
    switch (dep.license.category) {
      case "permissive":
        summary.commercialFriendly += 1;
        break;
      case "weak_copyleft":
        summary.weakCopyleft += 1;
        break;
      case "copyleft":
        summary.copyleft += 1;
        break;
      case "source_available":
        summary.sourceAvailable += 1;
        break;
      case "unknown":
        summary.unknown += 1;
        break;
    }
  }

  if (summary.sourceAvailable > 0) {
    const names = dependencies
      .filter((d) => d.license.category === "source_available")
      .map((d) => `${d.name} (${d.license.spdxId ?? "source-available"})`)
      .slice(0, 10);
    warnings.push(
      `Found ${summary.sourceAvailable} source-available / non-commercial dependency(ies): ${names.join(", ")}.`
    );
  }
  if (summary.copyleft > 0) {
    const names = dependencies
      .filter((d) => d.license.category === "copyleft")
      .map((d) => `${d.name} (${d.license.spdxId ?? "copyleft"})`)
      .slice(0, 10);
    warnings.push(
      `Found ${summary.copyleft} strong/network copyleft dependency(ies): ${names.join(", ")}.`
    );
  }
  if (summary.unknown > 0) {
    warnings.push(
      `${summary.unknown} dependency(ies) have no local license metadata available and were marked "unknown" (never fabricated).`
    );
  }

  return {
    rootPath: rootRealPath,
    projectLicense,
    projectLicenseFile,
    scannedFiles: Array.from(new Set(scannedFiles)),
    dependencies,
    summary,
    warnings: Array.from(new Set(warnings)),
  };
}

const RISK_SORT_ORDER: Record<LicenseCategory, number> = {
  source_available: 0,
  copyleft: 1,
  weak_copyleft: 2,
  unknown: 3,
  permissive: 4,
};

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function formatLocalScanMarkdown(result: LocalScanResult): string {
  const lines: string[] = [
    "# Local Project License & Dependency Audit",
    "",
    `- **Root Path:** \`${result.rootPath}\``,
    `- **Scanned Files:** ${result.scannedFiles.length > 0 ? result.scannedFiles.map((f) => `\`${f}\``).join(", ") : "None"}`,
  ];

  if (result.projectLicense) {
    lines.push(
      `- **Project License:** \`${result.projectLicense.spdxId ?? "Unknown"}\` — ${result.projectLicense.verdict} (${result.projectLicense.score}/20)${result.projectLicenseFile ? ` (file: \`${result.projectLicenseFile}\`)` : ""}`
    );
  } else {
    lines.push("- **Project License:** Not detected");
  }

  lines.push(
    "",
    "## Dependency License Breakdown",
    "",
    "| Category | Count |",
    "| --- | ---: |",
    `| Total Scanned | ${result.summary.total} |`,
    `| Commercial-Friendly (Permissive) | ${result.summary.commercialFriendly} |`,
    `| Weak Copyleft | ${result.summary.weakCopyleft} |`,
    `| Strong / Network Copyleft | ${result.summary.copyleft} |`,
    `| Source-Available / Non-Commercial | ${result.summary.sourceAvailable} |`,
    `| Unknown (No Local Metadata) | ${result.summary.unknown} |`
  );

  if (result.warnings.length > 0) {
    lines.push("", "## Warnings");
    for (const warning of result.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  if (result.dependencies.length > 0) {
    const sorted = [...result.dependencies].sort(
      (a, b) =>
        RISK_SORT_ORDER[a.license.category] - RISK_SORT_ORDER[b.license.category] ||
        a.name.localeCompare(b.name)
    );

    lines.push(
      "",
      "## Dependencies (Highest Risk First)",
      "",
      "| Package | Version | Ecosystem | SPDX | Category | Source |",
      "| --- | --- | --- | --- | --- | --- |"
    );

    for (const dep of sorted) {
      lines.push(
        `| \`${escapeMdCell(dep.name)}\` | ${escapeMdCell(dep.version ?? "-")} | ${escapeMdCell(dep.ecosystem)} | \`${escapeMdCell(dep.license.spdxId ?? "unknown")}\` | \`${dep.license.category}\` | \`${escapeMdCell(dep.sourceFile)}\` |`
      );
    }
  } else {
    lines.push("", "_No dependencies were declared in supported manifests (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`)._");
  }

  lines.push(
    "",
    "_100% local read-only scan (zero network calls). Dependencies without local license metadata are transparently marked `unknown` and never fabricated. Informational only — not legal advice._"
  );

  return lines.join("\n");
}
