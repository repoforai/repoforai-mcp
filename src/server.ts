import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  fetchGitHubRepoTelemetry,
  searchGitHubRepos,
  type GitHubClientOptions,
} from "./github.js";
import {
  computeEngineeringHealth,
  formatRepoComparisonMarkdown,
  formatRepoHealthMarkdown,
  formatSearchResultsMarkdown,
} from "./health.js";
import { formatLocalScanMarkdown, scanLocalProject } from "./scanner.js";
import { auditSpdxLicense, formatLicenseAuditMarkdown } from "./spdx.js";

export const SERVER_VERSION = "2.0.0";

export const TOOL_NAMES = [
  "audit_spdx_license",
  "scan_local_dependencies",
  "score_github_repo_health",
  "compare_github_repos",
  "search_github_ai_repos",
] as const;

export interface RepoForAIServerOptions extends GitHubClientOptions {
  /** Optional clock override for deterministic score testing. */
  now?: () => Date;
}

const OFFLINE_READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const GITHUB_READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: `Error: ${message}` }],
  };
}

export function createRepoForAIServer(options: RepoForAIServerOptions = {}): McpServer {
  const server = new McpServer({
    name: "repoforai-mcp",
    version: SERVER_VERSION,
  });

  const getNow = (): Date | undefined => (options.now ? options.now() : undefined);

  server.registerTool(
    "audit_spdx_license",
    {
      title: "Audit SPDX License or LICENSE Text",
      description:
        "Offline SPDX license and LICENSE text analyzer. Evaluates single or compound SPDX expressions (OR/AND/WITH) and raw LICENSE text to classify commercial permissiveness (0-20), obligations, and license traps (BSL-1.1, SSPL, AGPL, component-scoped or NOASSERTION mismatches).",
      inputSchema: {
        spdx_id: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .optional()
          .describe(
            'SPDX identifier or compound expression (e.g. "Apache-2.0", "MIT OR Apache-2.0", "Apache-2.0 AND AGPL-3.0", "NOASSERTION").'
          ),
        license_text: z
          .string()
          .min(1)
          .max(200_000)
          .optional()
          .describe(
            "Optional raw LICENSE file text or excerpt to detect real license terms and hidden commercial or copyleft traps."
          ),
        label: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Optional package or repository label displayed in the Markdown report heading."),
      },
      annotations: {
        title: "Audit SPDX License or LICENSE Text",
        ...OFFLINE_READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => {
      try {
        if (!args.spdx_id && !args.license_text) {
          return errorResult(
            "Provide at least one of spdx_id or license_text to perform an SPDX license audit."
          );
        }
        const audit = auditSpdxLicense({
          spdxId: args.spdx_id,
          licenseText: args.license_text,
        });
        return textResult(formatLicenseAuditMarkdown(audit, args.label));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "scan_local_dependencies",
    {
      title: "Scan Local Project License & Dependencies",
      description:
        "Strictly read-only offline audit of a local project directory. Inspects root LICENSE/COPYING files and parses package.json (resolving installed node_modules and package-lock.json), pyproject.toml, Cargo.toml, and go.mod to surface copyleft, source-available, and unknown licenses with zero network calls.",
      inputSchema: {
        project_path: z
          .string()
          .min(1)
          .max(4096)
          .describe("Absolute or relative path to the local project directory to inspect (read-only)."),
        include_dev_dependencies: z
          .boolean()
          .optional()
          .describe("Include development dependencies where applicable (default: false)."),
        max_dependencies: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe("Maximum number of dependencies to audit (1-500, default: 200)."),
      },
      annotations: {
        title: "Scan Local Project License & Dependencies",
        ...OFFLINE_READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => {
      try {
        const scan = await scanLocalProject({
          projectPath: args.project_path,
          includeDevDependencies: args.include_dev_dependencies,
          maxDependencies: args.max_dependencies,
        });
        return textResult(formatLocalScanMarkdown(scan));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "score_github_repo_health",
    {
      title: "Score GitHub Repository Engineering Health",
      description:
        "Fetches live public repository metadata, releases, and LICENSE text directly from the official GitHub REST API and computes a deterministic 0-100 Engineering Health Score locally (Maintenance 0-35, Fork Adoption 0-25, Release Cadence 0-20, Commercial License Clarity 0-20).",
      inputSchema: {
        repo: z
          .string()
          .min(1)
          .max(1000)
          .describe(
            'GitHub repository slug ("owner/name") or URL ("https://github.com/owner/name"), e.g. "vllm-project/vllm".'
          ),
      },
      annotations: {
        title: "Score GitHub Repository Engineering Health",
        ...GITHUB_READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => {
      try {
        const telemetry = await fetchGitHubRepoTelemetry(args.repo, options);
        const health = computeEngineeringHealth(telemetry, getNow());
        return textResult(formatRepoHealthMarkdown(telemetry, health));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "compare_github_repos",
    {
      title: "Compare Two GitHub Repositories",
      description:
        "Fetches live telemetry directly from the official GitHub REST API for two repositories, scores both locally with the deterministic 0-100 Engineering Health Score and SPDX commercial license classifier, and returns a side-by-side Markdown comparison.",
      inputSchema: {
        repo_a: z
          .string()
          .min(1)
          .max(1000)
          .describe('First GitHub repository ("owner/name" or https://github.com/owner/name).'),
        repo_b: z
          .string()
          .min(1)
          .max(1000)
          .describe('Second GitHub repository ("owner/name" or https://github.com/owner/name).'),
      },
      annotations: {
        title: "Compare Two GitHub Repositories",
        ...GITHUB_READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => {
      try {
        const [telemetryA, telemetryB] = await Promise.all([
          fetchGitHubRepoTelemetry(args.repo_a, options),
          fetchGitHubRepoTelemetry(args.repo_b, options),
        ]);
        const now = getNow();
        const healthA = computeEngineeringHealth(telemetryA, now);
        const healthB = computeEngineeringHealth(telemetryB, now);
        return textResult(
          formatRepoComparisonMarkdown(
            { telemetry: telemetryA, health: healthA },
            { telemetry: telemetryB, health: healthB }
          )
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "search_github_ai_repos",
    {
      title: "Search & Score GitHub Repositories",
      description:
        "Searches public repositories directly via the official GitHub REST Search API, scores each match locally with the deterministic 0-100 Engineering Health Score and SPDX commercial license classifier, and optionally filters to commercial-friendly permissive licenses.",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(1000)
          .describe('Search keywords or topic query (e.g. "mcp server", "llm inference", "rag").'),
        language: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe('Optional primary programming language filter (e.g. "TypeScript", "Python", "Rust").'),
        min_stars: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Optional minimum GitHub star count filter."),
        pushed_within_days: z
          .number()
          .int()
          .min(1)
          .max(3650)
          .optional()
          .describe("Optional freshness filter requiring a push within the last N days."),
        commercial_only: z
          .boolean()
          .optional()
          .describe(
            "When true, return only repositories with commercial-friendly permissive OSI licenses (MIT, Apache-2.0, BSD, ISC, etc.)."
          ),
        sort: z
          .enum(["stars", "updated"])
          .optional()
          .describe('GitHub search sort order ("stars" or "updated", default: "stars").'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Maximum scored repositories to return (1-20, default: 10)."),
      },
      annotations: {
        title: "Search & Score GitHub Repositories",
        ...GITHUB_READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => {
      try {
        const commercialOnly = Boolean(args.commercial_only);
        const requestedLimit = args.limit ?? 10;
        const fetchLimit = commercialOnly
          ? Math.min(20, Math.max(requestedLimit, requestedLimit * 2))
          : requestedLimit;

        const repos = await searchGitHubRepos(
          {
            query: args.query,
            language: args.language,
            minStars: args.min_stars,
            pushedWithinDays: args.pushed_within_days,
            sort: args.sort,
            limit: fetchLimit,
          },
          options
        );

        const now = getNow();
        let scored = repos.map((telemetry) => ({
          telemetry,
          health: computeEngineeringHealth(telemetry, now),
        }));

        if (commercialOnly) {
          scored = scored.filter((item) => item.health.license.commercialFriendly);
        }

        return textResult(
          formatSearchResultsMarkdown(
            args.query.trim(),
            scored.slice(0, requestedLimit),
            commercialOnly
          )
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
