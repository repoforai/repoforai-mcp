import type { GitHubRepoTelemetry } from "./github.js";
import { auditSpdxLicense, type LicenseAuditResult } from "./spdx.js";

export const HEALTH_SCORE_FORMULA_VERSION = "1.1";

export const HEALTH_SCORE_SCOPE =
  "Deterministic activity, fork-adoption, release-cadence, and commercial-license-permissiveness signal; not a code-security audit.";

export type HealthGrade = "A+" | "A" | "B+" | "B" | "C";

export interface HealthScoreResult {
  value: number;
  grade: HealthGrade;
  formulaVersion: string;
  components: {
    maintenance: { score: number; max: 35 };
    forkAdoption: { score: number; max: 25 };
    releaseCadence: { score: number; max: 20 };
    commercialLicenseClarity: { score: number; max: 20 };
  };
  license: LicenseAuditResult;
  notes: string[];
}

function resolveNowMs(now?: Date): number {
  if (now instanceof Date && Number.isFinite(now.getTime())) {
    return Math.floor(now.getTime());
  }
  return Date.now();
}

export function gradeFromScore(score: number): HealthGrade {
  if (score >= 92) return "A+";
  if (score >= 76) return "A";
  if (score >= 64) return "B+";
  if (score >= 50) return "B";
  return "C";
}

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

function sanitizeNonNegativeNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatNumber(n: number): string {
  return Math.floor(sanitizeNonNegativeNumber(n)).toLocaleString("en-US");
}

function formatDateShort(iso?: string | null): string {
  if (!iso || typeof iso !== "string") return "n/a";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "n/a";
  return new Date(ms).toISOString().slice(0, 10);
}

function formatForkRatio(stars: number, forks: number): string {
  const safeStars = sanitizeNonNegativeNumber(stars);
  const safeForks = sanitizeNonNegativeNumber(forks);
  if (safeStars <= 0) return "0.0%";
  return `${((safeForks / safeStars) * 100).toFixed(1)}%`;
}

function resolveDisplaySpdx(
  health: HealthScoreResult,
  telemetry: GitHubRepoTelemetry
): string {
  const fromLicense = health.license.spdxId?.trim();
  if (fromLicense) return fromLicense;
  const fromTelemetry = telemetry.spdxId?.trim();
  if (fromTelemetry) return fromTelemetry;
  return "Unknown";
}

function formatCategoryLabel(category: LicenseAuditResult["category"]): string {
  switch (category) {
    case "permissive":
      return "Permissive";
    case "weak_copyleft":
      return "Weak Copyleft";
    case "copyleft":
      return "Strong Copyleft";
    case "source_available":
      return "Source-Available (Non-OSI)";
    case "unknown":
      return "Unknown / Custom";
  }
}

function formatRepoStatus(telemetry: GitHubRepoTelemetry): string {
  if (telemetry.archived) return "Archived (read-only)";
  if (telemetry.disabled) return "Disabled";
  return "Active";
}

/**
 * Deterministic 0-100 Engineering Health Score (v1.1):
 * - Maintenance Freshness: 0-35 (0 if archived/disabled)
 * - Fork Adoption: 0-25
 * - Release Cadence: 0-20
 * - Commercial License Clarity / Permissiveness: 0-20 (from `auditSpdxLicense`)
 *
 * Passing a fixed `now` Date guarantees bit-for-bit reproducible outputs.
 */
export function computeEngineeringHealth(
  telemetry: GitHubRepoTelemetry,
  now?: Date
): HealthScoreResult {
  const safeNowMs = resolveNowMs(now);
  const notes: string[] = [];

  // 1. Maintenance Freshness (0-35; explicitly 0 when archived or disabled)
  const cleanPushedAt = (telemetry.pushedAt ?? "").trim() || null;
  let maintenance = 14;
  let staleDays: number | null = null;
  if (cleanPushedAt) {
    const pushedMs = Date.parse(cleanPushedAt);
    if (!Number.isNaN(pushedMs)) {
      staleDays = Math.max(0, Math.floor((safeNowMs - pushedMs) / 86_400_000));
      if (staleDays <= 14) maintenance = 35;
      else if (staleDays <= 30) maintenance = 31;
      else if (staleDays <= 60) maintenance = 26;
      else if (staleDays <= 90) maintenance = 20;
      else if (staleDays <= 180) maintenance = 12;
      else if (staleDays <= 365) maintenance = 6;
      else maintenance = 2;
    }
  }

  if (telemetry.archived) {
    maintenance = 0;
    notes.push("Repository is archived (read-only) on GitHub; maintenance score set to 0/35.");
  } else if (telemetry.disabled) {
    maintenance = 0;
    notes.push("Repository is disabled on GitHub; maintenance score set to 0/35.");
  } else if (staleDays !== null && staleDays > 180) {
    notes.push(`No pushes observed for ${staleDays} days; maintenance activity appears stale.`);
  } else if (staleDays === null) {
    notes.push("Last push timestamp unavailable; default maintenance baseline (14/35) applied.");
  }

  // 2. Developer Adoption & Fork Engagement (0-25)
  const stars = sanitizeNonNegativeNumber(telemetry.stars);
  const forks = sanitizeNonNegativeNumber(telemetry.forks);
  const forkScale = Math.min(16, Math.round(Math.log10(forks + 1) * 4.5));
  const forkRatio = stars > 0 ? forks / stars : 0;
  const ratioBonus =
    forkRatio >= 0.14
      ? 9
      : forkRatio >= 0.08
        ? 7
        : forkRatio >= 0.04
          ? 5
          : forks >= 50
            ? 3
            : 1;
  const forkAdoption = Math.min(25, forkScale + ratioBonus);

  // 3. Release Cadence / Discipline (0-20)
  const cleanReleaseTag = (telemetry.latestReleaseTag ?? "").trim() || null;
  const cleanReleaseAt = (telemetry.latestReleaseAt ?? "").trim() || null;
  const releaseCount90d = Math.floor(sanitizeNonNegativeNumber(telemetry.releaseCount90d));
  let releaseCadence = 6;
  if (cleanReleaseTag) {
    releaseCadence = 13;
    if (cleanReleaseAt) {
      const relMs = Date.parse(cleanReleaseAt);
      if (!Number.isNaN(relMs)) {
        const relDays = Math.max(0, (safeNowMs - relMs) / 86_400_000);
        if (relDays <= 45) releaseCadence = 20;
        else if (relDays <= 120) releaseCadence = 17;
        else if (relDays <= 240) releaseCadence = 14;
        else releaseCadence = 11;
      }
    }
    if (releaseCount90d >= 3) {
      notes.push(
        `Active release cadence: ${releaseCount90d} published releases in the last 90 days.`
      );
    }
  } else if (!telemetry.archived && !telemetry.disabled && staleDays !== null && staleDays <= 14) {
    // Active rolling-main projects earn partial credit
    releaseCadence = 11;
    notes.push(
      "No published GitHub Releases detected; active rolling-main pushes earn partial credit (11/20)."
    );
  } else {
    notes.push("No published GitHub Releases detected (baseline 6/20).");
  }

  // 4. Commercial License Clarity / Permissiveness (0-20)
  const license = auditSpdxLicense({
    spdxId: telemetry.spdxId,
    licenseText: telemetry.licenseText,
    referencedLicenses: telemetry.referencedLicenses,
  });
  const commercialLicenseClarity = Math.max(0, Math.min(20, Math.round(license.score)));

  if (!license.commercialFriendly) {
    notes.push(`Commercial license caution (${formatCategoryLabel(license.category)}): ${license.verdict}`);
  }
  if (license.dualOrComponentScoped) {
    notes.push("Dual or component-scoped licensing detected; inspect individual subdirectories and LICENSE clauses before commercial deployment.");
  }
  for (const warning of license.warnings) {
    if (warning && !notes.includes(warning)) {
      notes.push(warning);
    }
  }

  const value = Math.max(
    0,
    Math.min(100, maintenance + forkAdoption + releaseCadence + commercialLicenseClarity)
  );
  const grade = gradeFromScore(value);

  return {
    value,
    grade,
    formulaVersion: HEALTH_SCORE_FORMULA_VERSION,
    components: {
      maintenance: { score: maintenance, max: 35 },
      forkAdoption: { score: forkAdoption, max: 25 },
      releaseCadence: { score: releaseCadence, max: 20 },
      commercialLicenseClarity: { score: commercialLicenseClarity, max: 20 },
    },
    license,
    notes,
  };
}

/**
 * Formats a single repository's live GitHub telemetry and deterministic Engineering Health
 * breakdown as structured Markdown.
 */
export function formatRepoHealthMarkdown(
  telemetry: GitHubRepoTelemetry,
  health: HealthScoreResult
): string {
  const lines: string[] = [];

  lines.push(`# ${telemetry.fullName} — Engineering Health: ${health.value}/100 (${health.grade})`);
  lines.push("");
  if (telemetry.description) {
    lines.push(telemetry.description);
    lines.push("");
  }

  lines.push("## Repository Telemetry");
  lines.push("");
  lines.push(`- **Repository:** [${telemetry.fullName}](${telemetry.htmlUrl})`);
  lines.push(`- **Status:** ${formatRepoStatus(telemetry)}`);
  lines.push(
    `- **Stars / Forks:** ${formatNumber(telemetry.stars)} stars · ${formatNumber(telemetry.forks)} forks (${formatForkRatio(telemetry.stars, telemetry.forks)} fork/star ratio)`
  );
  lines.push(`- **Open Issues:** ${formatNumber(telemetry.openIssues)}`);
  const safeReleaseCount90d = Math.floor(sanitizeNonNegativeNumber(telemetry.releaseCount90d));
  lines.push(`- **Primary Language:** ${telemetry.language?.trim() || "Unspecified"}`);
  if (telemetry.topics.length > 0) {
    lines.push(`- **Topics:** ${telemetry.topics.slice(0, 10).map((t) => `\`${t}\``).join(", ")}`);
  }
  lines.push(`- **Default Branch:** \`${telemetry.defaultBranch}\``);
  lines.push(`- **Last Push:** ${formatDateShort(telemetry.pushedAt)}`);
  lines.push(
    `- **Latest Release:** ${
      telemetry.latestReleaseTag?.trim()
        ? `\`${telemetry.latestReleaseTag.trim()}\` (${formatDateShort(telemetry.latestReleaseAt)})${
            safeReleaseCount90d > 0
              ? ` · ${safeReleaseCount90d} release${safeReleaseCount90d === 1 ? "" : "s"} in last 90d`
              : ""
          }`
        : "None published"
    }`
  );
  lines.push("");

  lines.push(`## Score Breakdown (v${health.formulaVersion})`);
  lines.push("");
  lines.push("| Dimension | Score | Max | Signal |");
  lines.push("| --- | ---: | ---: | --- |");
  lines.push(
    `| Maintenance Freshness | ${health.components.maintenance.score} | ${health.components.maintenance.max} | ${escapeTableCell(
      telemetry.archived
        ? "Archived (0/35)"
        : telemetry.disabled
          ? "Disabled (0/35)"
          : `Last push ${formatDateShort(telemetry.pushedAt)}`
    )} |`
  );
  lines.push(
    `| Fork Adoption | ${health.components.forkAdoption.score} | ${health.components.forkAdoption.max} | ${escapeTableCell(
      `${formatNumber(telemetry.forks)} forks (${formatForkRatio(telemetry.stars, telemetry.forks)} of stars)`
    )} |`
  );
  lines.push(
    `| Release Cadence | ${health.components.releaseCadence.score} | ${health.components.releaseCadence.max} | ${escapeTableCell(
      telemetry.latestReleaseTag
        ? `${telemetry.latestReleaseTag} (${formatDateShort(telemetry.latestReleaseAt)})`
        : "No GitHub Releases"
    )} |`
  );
  const displaySpdx = resolveDisplaySpdx(health, telemetry);
  lines.push(
    `| Commercial License Clarity | ${health.components.commercialLicenseClarity.score} | ${health.components.commercialLicenseClarity.max} | ${escapeTableCell(
      `${displaySpdx} (${formatCategoryLabel(health.license.category)})`
    )} |`
  );
  lines.push(`| **Total** | **${health.value}** | **100** | **Grade ${health.grade}** |`);
  lines.push("");

  lines.push("## Commercial License Audit");
  lines.push("");
  lines.push(`- **Detected SPDX:** ${displaySpdx}`);
  if (health.license.detectedIds.length > 0) {
    lines.push(`- **Matched License IDs:** ${health.license.detectedIds.join(", ")}`);
  }
  lines.push(`- **Category:** ${formatCategoryLabel(health.license.category)}`);
  lines.push(`- **Commercial-Friendly:** ${health.license.commercialFriendly ? "Yes" : "No"}`);
  lines.push(`- **Verdict:** ${health.license.verdict}`);
  lines.push(`- **Summary:** ${health.license.summary}`);
  if (health.license.obligations.length > 0) {
    lines.push("- **Key Obligations:**");
    for (const item of health.license.obligations) {
      lines.push(`  - ${item}`);
    }
  }
  if (health.license.warnings.length > 0) {
    lines.push("- **License Warnings:**");
    for (const warning of health.license.warnings) {
      lines.push(`  - ${warning}`);
    }
  }
  lines.push("");

  if (health.notes.length > 0) {
    lines.push("## Engineering Notes");
    lines.push("");
    for (const note of health.notes) {
      lines.push(`- ${note}`);
    }
    lines.push("");
  }

  lines.push(`> **Scope (Engineering Health v${health.formulaVersion}):** ${HEALTH_SCORE_SCOPE}`);
  return lines.join("\n");
}

/**
 * Formats a side-by-side comparison of two repositories scored with Engineering Health v1.1.
 */
export function formatRepoComparisonMarkdown(
  a: { telemetry: GitHubRepoTelemetry; health: HealthScoreResult },
  b: { telemetry: GitHubRepoTelemetry; health: HealthScoreResult }
): string {
  const lines: string[] = [];

  lines.push(`# Repository Comparison: ${a.telemetry.fullName} vs ${b.telemetry.fullName}`);
  lines.push("");
  lines.push(
    `| Metric | ${escapeTableCell(a.telemetry.fullName)} | ${escapeTableCell(b.telemetry.fullName)} |`
  );
  lines.push("| --- | --- | --- |");
  lines.push(
    `| **Engineering Health** | **${a.health.value}/100 (${a.health.grade})** | **${b.health.value}/100 (${b.health.grade})** |`
  );
  lines.push(
    `| Maintenance (0-35) | ${a.health.components.maintenance.score}/35 | ${b.health.components.maintenance.score}/35 |`
  );
  lines.push(
    `| Fork Adoption (0-25) | ${a.health.components.forkAdoption.score}/25 | ${b.health.components.forkAdoption.score}/25 |`
  );
  lines.push(
    `| Release Cadence (0-20) | ${a.health.components.releaseCadence.score}/20 | ${b.health.components.releaseCadence.score}/20 |`
  );
  lines.push(
    `| Commercial License Clarity (0-20) | ${a.health.components.commercialLicenseClarity.score}/20 | ${b.health.components.commercialLicenseClarity.score}/20 |`
  );
  lines.push(
    `| Stars | ${formatNumber(a.telemetry.stars)} | ${formatNumber(b.telemetry.stars)} |`
  );
  lines.push(
    `| Forks | ${formatNumber(a.telemetry.forks)} (${formatForkRatio(a.telemetry.stars, a.telemetry.forks)}) | ${formatNumber(b.telemetry.forks)} (${formatForkRatio(b.telemetry.stars, b.telemetry.forks)}) |`
  );
  lines.push(
    `| Open Issues | ${formatNumber(a.telemetry.openIssues)} | ${formatNumber(b.telemetry.openIssues)} |`
  );
  lines.push(
    `| Language | ${escapeTableCell(a.telemetry.language ?? "Unspecified")} | ${escapeTableCell(b.telemetry.language ?? "Unspecified")} |`
  );
  lines.push(
    `| Status | ${escapeTableCell(formatRepoStatus(a.telemetry))} | ${escapeTableCell(formatRepoStatus(b.telemetry))} |`
  );
  lines.push(
    `| Last Push | ${formatDateShort(a.telemetry.pushedAt)} | ${formatDateShort(b.telemetry.pushedAt)} |`
  );
  lines.push(
    `| Latest Release | ${escapeTableCell(a.telemetry.latestReleaseTag ? `${a.telemetry.latestReleaseTag} (${formatDateShort(a.telemetry.latestReleaseAt)})` : "None")} | ${escapeTableCell(b.telemetry.latestReleaseTag ? `${b.telemetry.latestReleaseTag} (${formatDateShort(b.telemetry.latestReleaseAt)})` : "None")} |`
  );
  lines.push(
    `| SPDX License | ${escapeTableCell(resolveDisplaySpdx(a.health, a.telemetry))} | ${escapeTableCell(resolveDisplaySpdx(b.health, b.telemetry))} |`
  );
  lines.push(
    `| License Category | ${escapeTableCell(formatCategoryLabel(a.health.license.category))} | ${escapeTableCell(formatCategoryLabel(b.health.license.category))} |`
  );
  lines.push(
    `| Commercial-Friendly | ${a.health.license.commercialFriendly ? "Yes" : "No"} | ${b.health.license.commercialFriendly ? "Yes" : "No"} |`
  );
  lines.push("");

  lines.push("## Key Takeaways");
  lines.push("");
  if (a.health.value > b.health.value) {
    lines.push(
      `- **Higher Engineering Health:** \`${a.telemetry.fullName}\` leads by ${a.health.value - b.health.value} points (${a.health.value}/100 vs ${b.health.value}/100).`
    );
  } else if (b.health.value > a.health.value) {
    lines.push(
      `- **Higher Engineering Health:** \`${b.telemetry.fullName}\` leads by ${b.health.value - a.health.value} points (${b.health.value}/100 vs ${a.health.value}/100).`
    );
  } else {
    lines.push(
      `- **Engineering Health Tie:** Both repositories score ${a.health.value}/100 (${a.health.grade}).`
    );
  }

  if (a.health.license.commercialFriendly !== b.health.license.commercialFriendly) {
    const safe = a.health.license.commercialFriendly ? a : b;
    const caution = a.health.license.commercialFriendly ? b : a;
    lines.push(
      `- **Commercial Licensing:** \`${safe.telemetry.fullName}\` is commercial-friendly (${safe.health.license.spdxId?.trim() || "permissive"}), whereas \`${caution.telemetry.fullName}\` is flagged as **${formatCategoryLabel(caution.health.license.category)}** (${caution.health.license.verdict}).`
    );
  } else if (!a.health.license.commercialFriendly && !b.health.license.commercialFriendly) {
    lines.push(
      "- **Commercial Licensing:** Neither repository carries a clean permissive OSI license; review both LICENSE files before commercial adoption."
    );
  } else {
    lines.push(
      "- **Commercial Licensing:** Both repositories carry commercial-friendly licenses."
    );
  }

  for (const side of [a, b]) {
    if (side.telemetry.archived || side.telemetry.disabled) {
      lines.push(
        `- **Maintenance Risk:** \`${side.telemetry.fullName}\` is **${formatRepoStatus(side.telemetry)}** (maintenance score 0/35).`
      );
    }
  }

  lines.push("");
  lines.push(`> **Scope (Engineering Health v${HEALTH_SCORE_FORMULA_VERSION}):** ${HEALTH_SCORE_SCOPE}`);
  return lines.join("\n");
}

/**
 * Formats scored GitHub repository search results as a ranked Markdown table.
 */
export function formatSearchResultsMarkdown(
  query: string,
  items: Array<{ telemetry: GitHubRepoTelemetry; health: HealthScoreResult }>,
  commercialOnly: boolean
): string {
  const lines: string[] = [];

  lines.push(
    `# GitHub Repository Search: "${query}"${commercialOnly ? " (Commercial-Friendly Only)" : ""}`
  );
  lines.push("");

  if (items.length === 0) {
    lines.push(
      commercialOnly
        ? "No commercial-friendly GitHub repositories matched this search query. Try broadening your query or disabling `commercial_only` to inspect copyleft/source-available candidates."
        : "No GitHub repositories matched this search query. Try broadening your keywords or lowering `min_stars`."
    );
    lines.push("");
    lines.push(`> **Scope (Engineering Health v${HEALTH_SCORE_FORMULA_VERSION}):** ${HEALTH_SCORE_SCOPE}`);
    return lines.join("\n");
  }

  lines.push(
    `Showing ${items.length} scored repositor${items.length === 1 ? "y" : "ies"} fetched directly from the GitHub REST Search API.`
  );
  lines.push("");
  lines.push(
    "| # | Repository | Health | Stars | Forks | License | Commercial | Language | Last Push |"
  );
  lines.push("| ---: | --- | --- | ---: | ---: | --- | --- | --- | --- |");

  items.forEach(({ telemetry, health }, idx) => {
    const repoLink = `[${escapeTableCell(telemetry.fullName)}](${telemetry.htmlUrl})`;
    const licenseLabel = `${resolveDisplaySpdx(health, telemetry)} (${formatCategoryLabel(health.license.category)})`;
    lines.push(
      `| ${idx + 1} | ${repoLink} | **${health.value}/100 (${health.grade})** | ${formatNumber(telemetry.stars)} | ${formatNumber(telemetry.forks)} | ${escapeTableCell(licenseLabel)} | ${health.license.commercialFriendly ? "Yes" : "No"} | ${escapeTableCell(telemetry.language?.trim() || "-")} | ${formatDateShort(telemetry.pushedAt)} |`
    );
  });

  lines.push("");
  lines.push("## Candidate Summaries");
  lines.push("");
  for (const { telemetry, health } of items) {
    const desc = telemetry.description || "No description provided.";
    const caveat =
      !health.license.commercialFriendly
        ? ` _(License caution: ${health.license.verdict})_`
        : "";
    lines.push(
      `- **${telemetry.fullName}** (${health.value}/100 ${health.grade}): ${desc}${caveat}`
    );
  }

  lines.push("");
  lines.push(
    "_Note: Search results are scored from GitHub Search API metadata (without per-repo `/releases` or raw `/license` file fetches to conserve API quota). Run `score_github_repo_health` on shortlisted candidates for full release cadence and raw LICENSE text auditing._"
  );
  lines.push("");
  lines.push(`> **Scope (Engineering Health v${HEALTH_SCORE_FORMULA_VERSION}):** ${HEALTH_SCORE_SCOPE}`);
  return lines.join("\n");
}
