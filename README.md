# RepoForAI MCP Server

**Zero-API-key Remote MCP Server (`Streamable HTTP`) for live open-source AI GitHub intelligence.**

Query real-time 24h/7d star velocity, deterministic 0–100 Engineering Health Scores, SPDX commercial license verdicts (`MIT`/`Apache-2.0` vs `AGPL`/copyleft), head-to-head repository comparisons, open-source alternatives to proprietary AI tools, and clean `.md` architecture briefings directly from your AI coding assistant.

- **Endpoint:** `https://repoforai.com/mcp`
- **Transport:** Streamable HTTP (`POST`, JSON-RPC 2.0, MCP `2025-03-26`)
- **Authentication:** None required (free, public, strictly read-only)
- **Registry ID:** `com.repoforai/mcp`
- **Docs & Developer Portal:** [repoforai.com/developers](https://repoforai.com/developers)

---

## Quick Setup

### Claude Code CLI

```bash
claude mcp add --transport http repoforai https://repoforai.com/mcp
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

### Verify with `curl`

```bash
curl -sS -X POST https://repoforai.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Available Tools (5 Read-Only Tools)

All tools declare MCP read-only annotations (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`).

| Tool | Description | Key Arguments |
| :--- | :--- | :--- |
| `get_trending_ai_repos` | Fetch top trending open-source AI GitHub repositories with 24h/7d star velocity, Engineering Health Score, deploy signals, and commercial license verdicts. | `category` (`all`, `agents`, `coding-mcp`, `llm-inference`, `chat-apps`, `rag-data`, `multimodal`), `tab` (`24h`, `7d`, `radar`, `new`, `total`), `commercial_only` (`boolean`), `limit` (`1–25`) |
| `search_ai_repos` | Search the curated RepoForAI index by repository name, keyword, or GitHub topic tag. | `query` *(required)*, `limit` (`1–20`) |
| `get_repo_briefing` | Return the structured Markdown (`.md`) architecture briefing, SPDX license audit, and quickstart commands for an indexed GitHub repo. | `repo` *(required, `owner/name`, e.g. `vllm-project/vllm`)* |
| `compare_ai_repos` | Compare two open-source AI repositories side-by-side across stars, 24h/7d gain, health score, language, license, and positioning. | `repo_a` *(required)*, `repo_b` *(required)* |
| `get_open_source_alternatives` | Find verified open-source AI alternatives to commercial tools (`cursor`, `chatgpt`, `perplexity`, `elevenlabs`, `notebooklm`, `midjourney`, `devin`, `pinecone`, etc.) or another GitHub repository. | `target` *(required)*, `limit` (`1–15`) |

---

## Example Prompts

- *"Use RepoForAI to list the top 5 MIT/Apache-2.0 AI agent frameworks trending in the last 7 days."*
- *"Compare `vllm-project/vllm` vs `sgl-project/sglang` using RepoForAI."*
- *"Find self-hosted open-source alternatives to Perplexity with commercial-friendly licenses."*
- *"Fetch the RepoForAI engineering briefing for `openai/codex`."*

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
