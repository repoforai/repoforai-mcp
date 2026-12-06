import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callRemoteTool, SERVER_VERSION, type RemoteClientOptions } from "./client.js";

export const TOOL_NAMES = [
  "get_trending_ai_repos",
  "search_ai_repos",
  "get_repo_briefing",
  "compare_ai_repos",
  "get_open_source_alternatives",
] as const;

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export function createRepoForAIServer(options: RemoteClientOptions = {}): McpServer {
  const server = new McpServer({
    name: "repoforai-mcp",
    version: SERVER_VERSION,
  });

  server.registerTool(
    "get_trending_ai_repos",
    {
      title: "Get Trending Open-Source AI Repos",
      description:
        "Fetch top trending open-source AI repositories on GitHub tracked by RepoForAI with real 24h/7d star velocity and commercial license verdicts.",
      inputSchema: {
        category: z
          .enum(["all", "agents", "coding-mcp", "llm-inference", "chat-apps", "rag-data", "multimodal"])
          .optional()
          .describe("Optional AI track filter (default: all)"),
        tab: z
          .enum(["24h", "7d", "radar", "new", "total"])
          .optional()
          .describe("Ranking timeframe (default: 24h)"),
        commercial_only: z
          .boolean()
          .optional()
          .describe("When true, only returns permissive commercial-friendly licenses (MIT/Apache/BSD)."),
        limit: z
          .number()
          .min(1)
          .max(25)
          .optional()
          .describe("Max repositories to return (1-25, default: 10)"),
      },
      annotations: {
        title: "Get Trending Open-Source AI Repos",
        ...READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => callRemoteTool("get_trending_ai_repos", args, options)
  );

  server.registerTool(
    "search_ai_repos",
    {
      title: "Search Open-Source AI Repos",
      description:
        "Search RepoForAI curated index of open-source AI tools, LLMs, agents, MCP servers, and RAG libraries.",
      inputSchema: {
        query: z.string().min(1).describe("Search keyword, repo name, or topic tag"),
        limit: z.number().min(1).max(20).optional().describe("Max results (1-20, default: 10)"),
      },
      annotations: {
        title: "Search Open-Source AI Repos",
        ...READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => callRemoteTool("search_ai_repos", args, options)
  );

  server.registerTool(
    "get_repo_briefing",
    {
      title: "Get Repository Architecture Briefing",
      description:
        "Return the structured Markdown (.md) architecture briefing, license check, and quickstart commands for a GitHub AI repository.",
      inputSchema: {
        repo: z.string().min(1).describe("GitHub repo as owner/name (e.g. openai/codex)"),
      },
      annotations: {
        title: "Get Repository Architecture Briefing",
        ...READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => callRemoteTool("get_repo_briefing", args, options)
  );

  server.registerTool(
    "compare_ai_repos",
    {
      title: "Compare Two Open-Source AI Repos",
      description:
        "Compare two open-source AI repositories side-by-side on stars, 7d velocity, language, commercial license, and positioning.",
      inputSchema: {
        repo_a: z.string().min(1).describe("First repo name or owner/name (e.g. vllm or vllm-project/vllm)"),
        repo_b: z.string().min(1).describe("Second repo name or owner/name (e.g. unsloth or unslothai/unsloth)"),
      },
      annotations: {
        title: "Compare Two Open-Source AI Repos",
        ...READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => callRemoteTool("compare_ai_repos", args, options)
  );

  server.registerTool(
    "get_open_source_alternatives",
    {
      title: "Find Open-Source AI Alternatives",
      description:
        "Find top open-source AI alternatives to commercial tools (e.g. cursor, chatgpt, perplexity, notebooklm, elevenlabs, midjourney, devin, pinecone) or to another GitHub repo (owner/name).",
      inputSchema: {
        target: z
          .string()
          .min(1)
          .describe('Commercial product slug/name (e.g. "cursor", "perplexity") or GitHub owner/name'),
        limit: z.number().min(1).max(15).optional().describe("Max alternatives to return (1-15, default: 8)"),
      },
      annotations: {
        title: "Find Open-Source AI Alternatives",
        ...READ_ONLY_ANNOTATIONS,
      },
    },
    async (args) => callRemoteTool("get_open_source_alternatives", args, options)
  );

  return server;
}
