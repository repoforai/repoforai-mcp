#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRepoForAIServer, SERVER_VERSION } from "./server.js";

function parseArgs(argv: string[]): { help: boolean; version: boolean } {
  let help = false;
  let version = false;

  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "-v" || arg === "--version") {
      version = true;
    }
  }

  return { help, version };
}

function printHelp(): void {
  process.stdout.write(
    [
      `repoforai-mcp v${SERVER_VERSION} — Local-first stdio MCP server for SPDX license audits & GitHub Engineering Health scoring`,
      "",
      "Usage:",
      "  repoforai-mcp",
      "",
      "Options:",
      "  -v, --version     Show version",
      "  -h, --help        Show this help message",
      "",
      "Environment (all optional):",
      "  GITHUB_TOKEN          GitHub personal access token for direct GitHub REST API calls (raises rate limit from 60 to 5,000 req/hr; falls back to GH_TOKEN)",
      "  REPOFORAI_TIMEOUT_MS  HTTP timeout in milliseconds for GitHub REST API requests (default: 15000)",
      "",
      "Offline tools (audit_spdx_license, scan_local_dependencies) run with zero network calls.",
      "Repository: https://github.com/repoforai/repoforai-mcp",
    ].join("\n") + "\n"
  );
}

async function main(): Promise<void> {
  const { help, version } = parseArgs(process.argv.slice(2));

  if (help) {
    printHelp();
    return;
  }

  if (version) {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }

  const server = createRepoForAIServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`repoforai-mcp fatal error: ${message}\n`);
  process.exit(1);
});
