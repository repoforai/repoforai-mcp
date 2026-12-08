# RepoForAI MCP Server

[![RepoForAI MCP Server on AI Agents Listing](https://aiagentslisting.com/repoforai-mcp-server/badge.svg?claim=75e5a2a5316da40a6868c71ded6947d1)](https://aiagentslisting.com/mcp/repoforai-mcp-server)

**Zero-API-key MCP Server (`Streamable HTTP` + local `stdio` bridge) for live open-source AI GitHub intelligence.**

Give Claude Code, Codex, Cursor, Windsurf, Claude Desktop, or VS Code real-time 24h/7d GitHub star velocity, deterministic 0–100 Engineering Health Scores, SPDX commercial license verdicts (`MIT`/`Apache-2.0` vs `AGPL`/copyleft), head-to-head repository comparisons, open-source alternatives to proprietary AI tools, and clean `.md` architecture briefings in one call.

- **Hosted Remote Endpoint:** `https://repoforai.com/mcp` (Streamable HTTP, JSON-RPC 2.0, MCP `2025-03-26`)
- **Local Stdio Bridge (`npx`):** `npx -y github:repoforai/repoforai-mcp` (TypeScript, `@modelcontextprotocol/sdk`, MIT)
- **Authentication:** None required (free, public, strictly read-only)
- **Official MCP Registry:** `com.repoforai/mcp`
- **Glama Connector:** [glama.ai/mcp/connectors/com.repoforai/mcp](https://glama.ai/mcp/connectors/com.repoforai/mcp)
- **Docs & Developer Portal:** [repoforai.com/developers](https://repoforai.com/developers) (EN / 简体中文)

### Why use RepoForAI MCP instead of raw GitHub search?

- **Real momentum, not stale total stars:** Returns 24h/7d star velocity from 6-hour snapshots so agents surface rising tools instead of legacy repos.
- **Commercial license & health filtering in one call:** Filter directly with `commercial_only: true` (`MIT`/`Apache-2.0`/`BSD`) alongside deterministic 0–100 Engineering Health Scores and deploy signals (`Docker`, `MCP`, `CLI`, `Local AI`, `Self-Hosted`).
- **Ready-to-reason Markdown:** Structured comparison tables, open-source alternative lists, and `.md` engineering briefings designed for agent context windows.

---

## Quick Setup

### Claude Code CLI

```bash
claude mcp add --transport http repoforai https://repoforai.com/mcp
```

### OpenAI Codex CLI

```bash
codex mcp add repoforai --url https://repoforai.com/mcp
```

Or add to `~/.codex/config.toml`:

```toml
[mcp_servers.repoforai]
url = "https://repoforai.com/mcp"
```

### Cursor / Windsurf (`mcp.json`)

```json
{
  "mcpServers": {
    "repoforai": {
      "url": "https://repoforai.com/mcp"
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "repoforai": {
      "type": "http",
      "url": "https://repoforai.com/mcp"
    }
  }
}
```

### Claude Desktop / Stdio-Only Clients (`npx`)

For MCP clients that require a local `stdio` command, run the open-source TypeScript MCP server in this repository (built with `@modelcontextprotocol/sdk`):

```json
{
  "mcpServers": {
    "repoforai": {
      "command": "npx",
      "args": ["-y", "github:repoforai/repoforai-mcp"]
    }
  }
}
```

Or build and run locally from source (Node.js 18.18+):

```bash
git clone https://github.com/repoforai/repoforai-mcp.git
cd repoforai-mcp
npm install
npm test
npm start
```

Optional environment variables: `REPOFORAI_MCP_URL` (default `https://repoforai.com/mcp`) and `REPOFORAI_MCP_TIMEOUT_MS` (default `15000`).

### Verify with `curl`

```bash
curl -sS -X POST https://repoforai.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Live Sample Outputs

Real responses returned by `POST https://repoforai.com/mcp` (snapshot from 2026-12-04):

### 1. Side-by-side comparison (`compare_ai_repos`)

> **Prompt:** *"Compare `vllm-project/vllm` vs `sgl-project/sglang` using RepoForAI."*

```markdown
# vllm-project/vllm vs sgl-project/sglang

| Metric | vllm-project/vllm | sgl-project/sglang |
| --- | --- | --- |
| Stars | 98,190 | 39,353 |
| 24h / 7d Gain | +63 / +465 | +51 / +237 |
| Engineering Health | A+ (100/100) | A+ (100/100) |
| Language | Python | Python |
| License | Apache-2.0 · Commercial Friendly | Apache-2.0 · Commercial Friendly |
| Positioning | Paged-KV inference engine for high-throughput, self-hosted LLM serving | Self-hosted inference runtime for serving LLMs and multimodal models across accelerators |

Full comparison page: https://repoforai.com/vs/sglang-vs-vllm
Embed comparison chart: https://repoforai.com/badge/vs/sglang-vs-vllm.svg
```

<a href="https://repoforai.com/vs/sglang-vs-vllm">
  <img alt="vllm-project/vllm vs sgl-project/sglang on RepoForAI" src="https://repoforai.com/badge/vs/sglang-vs-vllm.svg" width="100%">
</a>

### 2. Commercial-safe 7-day momentum (`get_trending_ai_repos`)

> **Tool call:** `get_trending_ai_repos({ "tab": "7d", "commercial_only": true, "limit": 3 })`

```markdown
# RepoForAI Trending (all · 7d)

1. **stablyai/orca** (★ 155.6k | +1.7k 24h / +13.8k 7d | Health A+ 96/100 | TypeScript | MIT · Commercial Friendly | MCP, Self-Hosted, CLI)
   An Electron IDE for running coding agents in parallel Git worktrees
   Profile: https://repoforai.com/repo/stablyai/orca | Briefing: https://repoforai.com/repo/stablyai/orca.md

2. **elementalsouls/Claude-BugHunter** (★ 35k | +833 24h / +8.6k 7d | Health A+ 92/100 | Python | MIT · Commercial Friendly | CLI, MCP)
   Claude Code skills, CLI, and MCP integrations for security triage and reporting
   Profile: https://repoforai.com/repo/elementalsouls/Claude-BugHunter | Briefing: https://repoforai.com/repo/elementalsouls/Claude-BugHunter.md

3. **morluto/rea** (★ 488.8k | +478 24h / +7.6k 7d | Health A+ 100/100 | TypeScript | MIT · Commercial Friendly | MCP, CLI, Local AI)
   A local CLI and MCP server for evidence-backed app and binary analysis
   Profile: https://repoforai.com/repo/morluto/rea | Briefing: https://repoforai.com/repo/morluto/rea.md
```

### 3. Open-source alternatives lookup (`get_open_source_alternatives`)

> **Prompt:** *"Find self-hosted open-source alternatives to Perplexity using RepoForAI."*

```markdown
# Open-Source Alternatives to Perplexity (Perplexity AI)
> Open-source AI search & deep-research tools pair SearXNG or Firecrawl with your chosen LLM for uncapped private research.

1. **bytedance/deer-flow** (★ 86.1k · Health A+ 100/100 · MIT)
   Self-hosted LangGraph agent runtime for long-running research, coding, and content creation
   Profile: https://repoforai.com/repo/bytedance/deer-flow
2. **ItzCrazyKns/Vane** (★ 38.4k · Health A+ 92/100 · MIT)
   Self-hosted AI search with SearxNG, local or cloud LLMs, and cited answers.
   Profile: https://repoforai.com/repo/ItzCrazyKns/Vane
3. **assafelovic/gpt-researcher** (★ 31.1k · Health A+ 98/100 · Apache-2.0)
   Planner–executor agent for cited research across the web and local documents
   Profile: https://repoforai.com/repo/assafelovic/gpt-researcher
4. **fdarkaou/open-deep-research** (★ 879 · Health A 82/100 · MIT)
   Self-hosted Next.js research app for recursive web search and cited reports
   Profile: https://repoforai.com/repo/fdarkaou/open-deep-research

Full page: https://repoforai.com/alternatives/perplexity
```

---

## Available Tools (5 Read-Only Tools)

All tools declare explicit human-readable titles and read-only MCP annotations (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`).

| Tool | Title | Description | Key Arguments |
| :--- | :--- | :--- | :--- |
| `get_trending_ai_repos` | Get Trending Open-Source AI Repos | Fetch top trending open-source AI GitHub repositories with 24h/7d star velocity, Engineering Health Score, deploy signals, and commercial license verdicts. | `category` (`all`, `agents`, `coding-mcp`, `llm-inference`, `chat-apps`, `rag-data`, `multimodal`), `tab` (`24h`, `7d`, `radar`, `new`, `total`), `commercial_only` (`boolean`), `limit` (`1–25`) |
| `search_ai_repos` | Search Open-Source AI Repos | Search the curated RepoForAI index by repository name, keyword, or GitHub topic tag. | `query` *(required)*, `limit` (`1–20`) |
| `get_repo_briefing` | Get Repository Architecture Briefing | Return the structured Markdown (`.md`) architecture briefing, SPDX license audit, and quickstart commands for an indexed GitHub repo. | `repo` *(required, `owner/name`, e.g. `vllm-project/vllm`)* |
| `compare_ai_repos` | Compare Two Open-Source AI Repos | Compare two open-source AI repositories side-by-side across stars, 24h/7d gain, health score, language, license, and positioning. | `repo_a` *(required)*, `repo_b` *(required)* |
| `get_open_source_alternatives` | Find Open-Source AI Alternatives | Find verified open-source AI alternatives to commercial tools (`cursor`, `chatgpt`, `perplexity`, `elevenlabs`, `notebooklm`, `midjourney`, `devin`, `pinecone`, etc.) or another GitHub repository. | `target` *(required)*, `limit` (`1–15`) |

---

## Related Public Endpoints

- **Web Index:** [repoforai.com](https://repoforai.com)
- **Public JSON API:** `https://repoforai.com/api/trending` & `https://repoforai.com/api/repos/{owner}/{repo}`
- **Markdown Briefings:** `https://repoforai.com/repo/{owner}/{repo}.md`
- **Adaptive Star History & Health SVG Badges:** [repoforai.com/badges](https://repoforai.com/badges)
- **API Catalog & Discovery:** `https://repoforai.com/.well-known/api-catalog`, `https://repoforai.com/llms.txt`

---

## Privacy, Security & Contact

- Strictly read-only access to public open-source GitHub repository metadata and deterministic scoring telemetry.
- No API keys, OAuth scopes, or personal user data are required.
- Questions, repo corrections, or bug reports: `support@repoforai.com` or [repoforai.com/about](https://repoforai.com/about).

## License

MIT © 2026 RepoForAI
