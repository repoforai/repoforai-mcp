#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_ENDPOINT, SERVER_VERSION } from "./client.js";
import { createRepoForAIServer } from "./server.js";

function parseArgs(argv: string[]): { help: boolean; version: boolean; endpoint?: string } {
  let help = false;
  let version = false;
  let endpoint: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "-v" || arg === "--version") {
      version = true;
    } else if (arg === "--endpoint" && argv[i + 1]) {
      endpoint = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--endpoint=")) {
      endpoint = arg.slice("--endpoint=".length);
    }
  }

  return { help, version, endpoint };
}

function printHelp(): void {
  process.stdout.write(
    [
      `repoforai-mcp v${SERVER_VERSION} — RepoForAI Model Context Protocol (stdio) server`,
      "",
      "Usage:",
      "  repoforai-mcp [--endpoint <url>]",
      "",
      "Options:",
      `  --endpoint <url>  Remote Streamable HTTP MCP endpoint (default: ${DEFAULT_ENDPOINT})`,
      "  -v, --version     Show version",
      "  -h, --help        Show this help message",
      "",
      "Environment:",
      `  REPOFORAI_MCP_URL         Override endpoint URL (default: ${DEFAULT_ENDPOINT})`,
      "  REPOFORAI_MCP_TIMEOUT_MS  Request timeout in milliseconds (default: 15000)",
      "",
      "Docs: https://repoforai.com/developers",
    ].join("\n") + "\n"
  );
}

async function main(): Promise<void> {
  const { help, version, endpoint } = parseArgs(process.argv.slice(2));

  if (help) {
    printHelp();
    return;
  }

  if (version) {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }

  const server = createRepoForAIServer({ endpoint });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`repoforai-mcp fatal error: ${message}\n`);
  process.exit(1);
});
