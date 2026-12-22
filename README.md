# RepoForAI MCP Server (`repoforai-mcp`)

[![RepoForAI MCP Server on AI Agents Listing](https://aiagentslisting.com/repoforai-mcp-server/badge.svg?claim=75e5a2a5316da40a6868c71ded6947d1)](https://aiagentslisting.com/mcp/repoforai-mcp-server) [![repoforai/repoforai-mcp MCP server](https://glama.ai/mcp/servers/repoforai/repoforai-mcp/badges/score.svg)](https://glama.ai/mcp/servers/repoforai/repoforai-mcp)

**Standalone, local-first Model Context Protocol (`stdio`) server for offline SPDX license & local dependency auditing plus deterministic 0–100 GitHub Engineering Health Scoring.**

`repoforai-mcp` v2.2.0 runs **100% locally from source** with zero hosted backend dependencies:
- **Zero dependency on `repoforai.com`:** No remote proxy, no API keys required, and no telemetry.
- **Offline License & Dependency Auditing (`openWorldHint: false`):** Pure TypeScript SPDX expression parser (`OR`/`AND`/`WITH`), raw `LICENSE` trap detector (BSL-1.1, SSPL, Elastic-2.0, Llama Community, CC-BY-NC, Fair Source, component-scoped AGPL traps behind `NOASSERTION`, and explicit in-repo secondary license path checks such as `ee/LICENSE`), and read-only local project scanner (`package.json` + `node_modules` / `package-lock.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`).
- **Direct GitHub REST API Health Scoring (`openWorldHint: true`):** Fetches repository metadata, releases, raw `LICENSE`, and any explicitly referenced in-repo secondary license files (e.g. `ee/LICENSE`, up to 3 paths) directly from official `https://api.github.com` and computes the deterministic 0–100 Engineering Health Score (`v1.1`) locally on your machine.

### Local Audit (`repoforai-mcp`) vs. Hosted Remote Discovery (`repoforai.com/mcp`)

These are **two separate MCP servers with different transports and toolsets**—do not treat `npx -y github:repoforai/repoforai-mcp` as a local mirror of the hosted `/mcp` catalog endpoint:

| Server | Transport & Registry ID | Toolset & Network Scope |
| :--- | :--- | :--- |
| **This Repo (`repoforai-mcp` v2.2.0)** | Local `stdio` (`com.repoforai/local-mcp` in `server.json`) | Offline SPDX & local dependency scanning (`audit_spdx_license`, `scan_local_dependencies`) + direct `api.github.com` health scoring (`score_github_repo_health`, `compare_github_repos`, `search_github_ai_repos`). Never calls `repoforai.com`. |
| **Hosted Remote MCP (`https://repoforai.com/mcp`)** | Remote Streamable HTTP (Official MCP Registry `com.repoforai/mcp`) | Hosted directory discovery tools (trending repos, catalog search, `.md` briefings, `/vs` comparisons, commercial alternatives). See [repoforai.com/developers](https://repoforai.com/developers). |

Both servers share the same **Engineering Health Score `v1.1`** rubric (`A+ >= 92`). **License evidence inputs differ:** hosted `repoforai.com` combines GitHub telemetry with manually curated license overrides (covering multi-file `NOTICE`/`LICENSE-EE` splits and upstream relicenses), whereas standalone `repoforai-mcp` evaluates strictly from live GitHub API files (root `LICENSE` plus explicitly referenced in-repo license paths like `ee/LICENSE`).

---

## Quick Setup

### Claude Desktop / Cursor / Windsurf (`mcp.json`)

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

### Claude Code CLI

```bash
claude mcp add repoforai -- npx -y github:repoforai/repoforai-mcp
```

### OpenAI Codex CLI

```bash
codex mcp add repoforai -- npx -y github:repoforai/repoforai-mcp
```

Or add to `~/.codex/config.toml`:

```toml
[mcp_servers.repoforai]
command = "npx"
args = ["-y", "github:repoforai/repoforai-mcp"]
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "repoforai": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "github:repoforai/repoforai-mcp"]
    }
  }
}
```

### Docker (Standalone Local Container)

Build and run the multi-stage Node 22 Alpine image directly from source:

```bash
docker build -t repoforai-mcp .
docker run -i --rm repoforai-mcp
```

To raise GitHub API rate limits or scan a local workspace read-only inside Docker:

```bash
docker run -i --rm \
  -e GITHUB_TOKEN="${GITHUB_TOKEN}" \
  -v "$(pwd):/workspace:ro" \
  repoforai-mcp
```

### Run Locally from Source (Node.js 18.18+)

```bash
git clone https://github.com/repoforai/repoforai-mcp.git
cd repoforai-mcp
npm ci
npm run typecheck
npm test
npm start
```

---

## Configuration (All Optional)

| Environment Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `GITHUB_TOKEN` (or `GH_TOKEN`) | No | *(unset)* | Optional GitHub token sent only to `https://api.github.com` to raise the GitHub REST API rate limit from 60 to 5,000 requests/hour. Not needed for offline SPDX or local dependency scans. |
| `REPOFORAI_TIMEOUT_MS` | No | `15000` | Request timeout in milliseconds (clamped `100`–`120000`) for direct GitHub REST API requests. |

---

## Available Tools (5 Read-Only Tools)

All 5 tools are strictly read-only (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`). Offline tools set `openWorldHint: false`; direct GitHub REST API tools set `openWorldHint: true`.

| Tool | Network | Title | Key Arguments |
| :--- | :--- | :--- | :--- |
| `audit_spdx_license` | **Offline** (`openWorldHint: false`) | Audit SPDX License or LICENSE Text | `spdx_id` *(optional)*, `license_text` *(optional)*, `label` *(optional)* — provide at least one of `spdx_id` or `license_text` |
| `scan_local_dependencies` | **Offline** (`openWorldHint: false`) | Scan Local Project License & Dependencies | `project_path` *(required)*, `include_dev_dependencies` *(default: `false`)*, `max_dependencies` *(`1–500`, default: `200`)* |
| `score_github_repo_health` | Direct `api.github.com` (`openWorldHint: true`) | Score GitHub Repository Engineering Health | `repo` *(required — `owner/name` or `https://github.com/owner/name`)* |
| `compare_github_repos` | Direct `api.github.com` (`openWorldHint: true`) | Compare Two GitHub Repositories | `repo_a` *(required)*, `repo_b` *(required)* |
| `search_github_ai_repos` | Direct `api.github.com` (`openWorldHint: true`) | Search & Score GitHub Repositories | `query` *(required)*, `language`, `min_stars`, `pushed_within_days`, `commercial_only` *(boolean)*, `sort` (`stars` \| `updated`), `limit` *(`1–20`, default: `10`)* |

---

## Deterministic Engineering Health Score v1.1 Methodology

Every score is computed locally with open, reproducible rules in [`src/health.ts`](./src/health.ts) and [`src/spdx.ts`](./src/spdx.ts), aligned with [RepoForAI Methodology v1.1](https://repoforai.com/methodology):

| Component | Weight | How It Is Computed |
| :--- | ---: | :--- |
| **Maintenance Freshness** | `0–35` | Days since last push (`<=14d`: 35, `<=30d`: 31, `<=60d`: 26, `<=90d`: 20, `<=180d`: 12, `<=365d`: 6, `>365d`: 2). Archived or disabled repos score `0/35`. |
| **Fork Adoption** | `0–25` | Logarithmic fork scale (`0–16`) plus fork-to-star engagement bonus (`1–9`). |
| **Release Cadence** | `0–20` | Published GitHub release recency (`<=45d`: 20, `<=120d`: 17, `<=240d`: 14, `>240d`: 11; release without timestamp: 13). With no published releases, active rolling-main pushes (`<=14d`, non-archived) earn `11` (baseline `6`); `>=3` releases in 90d are logged as an engineering note. |
| **Commercial License Clarity** | `0–20` | Permissive OSI (`MIT`, `Apache-2.0`, `BSD`, `PostgreSQL`, `ISC`, `0BSD`, `Unlicense`, `CC0-1.0`, `Zlib`): `20`; Weak Copyleft (`MPL-2.0`, `LGPL`, `EPL-2.0`): `15`; Strong / Network Copyleft (`GPL`, `AGPL`): `11`; Source-Available / Non-Commercial (`BSL-1.1`, `SSPL`, `Elastic-2.0`, `Llama`, `CC-BY-NC`, `FSL`) or Unknown: `6`. |

**Grade Cutoffs (`v1.1`):** `A+` (`>= 92`) · `A` (`>= 76`) · `B+` (`>= 64`) · `B` (`>= 50`) · `C` (`< 50`). Strong copyleft projects cap at `91/100` (`A`) and do not receive `A+`. *(Legacy `repoforai-mcp` `v2.0.0` used rubric `v1.0` with `A+ >= 88`.)*

> **Scope Disclaimer:** Engineering Health Score v1.1 is a deterministic activity, fork-adoption, release-cadence, and commercial-license-permissiveness signal — **not** a code-security audit or legal advice.

---

## Example Tool Outputs

### 1. Offline SPDX & License Trap Audit (`audit_spdx_license`)

```markdown
## SPDX License Audit: hybrid-pkg

- **SPDX Identifier:** `Apache-2.0 AND AGPL-3.0`
- **Category:** Strong / Network Copyleft (`copyleft`)
- **Commercial-Friendly (Permissive):** No
- **Commercial License Score:** 11 / 20
- **Verdict:** Mixed / Component-Scoped (Apache-2.0 AND AGPL-3.0) · Copyleft Warning
- **Detected Identifiers:** `Apache-2.0`, `AGPL-3.0`
- **Dual / Component-Scoped:** Yes
```

### 2. Offline Local Project Dependency Scan (`scan_local_dependencies`)

```markdown
# Local Project License & Dependency Audit

- **Root Path:** `/path/to/project`
- **Scanned Files:** `LICENSE`, `package.json`, `package-lock.json`
- **Project License:** `MIT` — MIT · Permissive Open Source (Commercial-Friendly) (20/20) (file: `LICENSE`)

## Dependency License Breakdown

| Category | Count |
| --- | ---: |
| Total Scanned | 2 |
| Commercial-Friendly (Permissive) | 2 |
| Weak Copyleft | 0 |
| Strong / Network Copyleft | 0 |
| Source-Available / Non-Commercial | 0 |
| Unknown (No Local Metadata) | 0 |
```

---

## Security & Privacy

- **100% Local Execution:** All SPDX parsing, local filesystem scanning, and Engineering Health scoring execute inside your local Node.js process (or container).
- **Strictly Read-Only:** Never modifies files, writes to disk, or performs authenticated GitHub mutations.
- **Path & SSRF Hardening:** `scan_local_dependencies` enforces `realpath`-based root containment to block symlink escapes and directory traversal, caps dependency reads (`<= 500`), and transparently labels dependencies without local license metadata as `unknown` (never fabricating licenses). GitHub tools strictly validate `owner/repo` slugs and communicate exclusively with `https://api.github.com`.

---

## Glama MCP Server

`repoforai-mcp` is listed and scored on Glama (`A` license / `A` quality / `B` maintenance):

[![repoforai/repoforai-mcp MCP server](https://glama.ai/mcp/servers/repoforai/repoforai-mcp/badge)](https://glama.ai/mcp/servers/repoforai/repoforai-mcp)

Visit the [Glama listing](https://glama.ai/mcp/servers/repoforai/repoforai-mcp) to:
- browse the 5 read-only tool definitions and check the server's quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

---

## Related Project & Maintainer

Maintained as a standalone MIT open-source tool alongside [RepoForAI](https://repoforai.com), sharing the same published deterministic Engineering Health Score v1.1 specification. **No RepoForAI account, API key, or hosted backend is required to use this MCP server.**

- Bug reports & pull requests: [github.com/repoforai/repoforai-mcp/issues](https://github.com/repoforai/repoforai-mcp/issues)
- Contact: `support@repoforai.com`

## License

MIT © 2026 RepoForAI
