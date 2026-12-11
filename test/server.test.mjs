import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRepoForAIServer, SERVER_VERSION, TOOL_NAMES } from "../dist/server.js";

const execFileAsync = promisify(execFile);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createMockGitHubFetch(capturedUrls) {
  const repos = {
    "acme/fast-llm": {
      full_name: "acme/fast-llm",
      name: "fast-llm",
      owner: { login: "acme" },
      html_url: "https://github.com/acme/fast-llm",
      description: "High-throughput local inference engine",
      language: "Python",
      topics: ["llm", "inference"],
      stargazers_count: 25000,
      forks_count: 3800,
      open_issues_count: 140,
      archived: false,
      disabled: false,
      default_branch: "main",
      created_at: "2024-01-10T00:00:00Z",
      pushed_at: "2026-12-08T00:00:00Z",
      updated_at: "2026-12-08T00:00:00Z",
      license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" },
    },
    "acme/bsl-db": {
      full_name: "acme/bsl-db",
      name: "bsl-db",
      owner: { login: "acme" },
      html_url: "https://github.com/acme/bsl-db",
      description: "Source-available database engine",
      language: "Rust",
      topics: ["database"],
      stargazers_count: 12000,
      forks_count: 900,
      open_issues_count: 85,
      archived: false,
      disabled: false,
      default_branch: "main",
      created_at: "2023-06-01T00:00:00Z",
      pushed_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
      license: { spdx_id: "NOASSERTION", name: "Other" },
    },
    "acme/agpl-agent": {
      full_name: "acme/agpl-agent",
      name: "agpl-agent",
      owner: { login: "acme" },
      html_url: "https://github.com/acme/agpl-agent",
      description: "Network copyleft autonomous agent",
      language: "TypeScript",
      topics: ["agents"],
      stargazers_count: 8000,
      forks_count: 750,
      open_issues_count: 42,
      archived: false,
      disabled: false,
      default_branch: "main",
      created_at: "2024-03-01T00:00:00Z",
      pushed_at: "2026-12-09T00:00:00Z",
      updated_at: "2026-12-09T00:00:00Z",
      license: { spdx_id: "AGPL-3.0", name: "GNU Affero General Public License v3.0" },
    },
  };

  return async (url) => {
    const rawUrl = String(url);
    capturedUrls.push(rawUrl);
    const parsed = new URL(rawUrl);

    assert.equal(parsed.origin, "https://api.github.com", "All network calls must target GitHub REST API directly");

    if (parsed.pathname === "/search/repositories") {
      return jsonResponse({
        items: [repos["acme/fast-llm"], repos["acme/agpl-agent"], repos["acme/bsl-db"]],
      });
    }

    const repoMatch = /^\/repos\/([^/]+\/[^/]+)$/.exec(parsed.pathname);
    if (repoMatch) {
      const data = repos[repoMatch[1]];
      return data ? jsonResponse(data) : jsonResponse({ message: "Not Found" }, 404);
    }

    const releasesMatch = /^\/repos\/([^/]+\/[^/]+)\/releases$/.exec(parsed.pathname);
    if (releasesMatch) {
      return jsonResponse([
        { tag_name: "v2.4.0", draft: false, prerelease: false, published_at: "2026-12-01T00:00:00Z" },
        { tag_name: "v2.3.0", draft: false, prerelease: false, published_at: "2026-11-01T00:00:00Z" },
      ]);
    }

    const licenseMatch = /^\/repos\/([^/]+\/[^/]+)\/license$/.exec(parsed.pathname);
    if (licenseMatch) {
      if (licenseMatch[1] === "acme/bsl-db") {
        const bslText =
          "Business Source License 1.1\nLicensor: Acme Corp\nAdditional Use Grant: Non-production only.\nChange Date: 2029-01-01";
        return jsonResponse({
          encoding: "base64",
          content: Buffer.from(bslText, "utf8").toString("base64"),
          license: { spdx_id: "NOASSERTION", name: "Other" },
        });
      }
      return jsonResponse({ message: "Not Found" }, 404);
    }

    return jsonResponse({ message: "Not Found" }, 404);
  };
}

test("MCP server registers all 5 tools with exact schemas and read-only/openWorld annotations", async () => {
  const server = createRepoForAIServer();
  const client = new Client({ name: "schema-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    [...TOOL_NAMES]
  );

  const byName = new Map(tools.map((t) => [t.name, t]));
  for (const tool of tools) {
    assert.ok(tool.title && tool.title.length > 0, `${tool.name} must define a title`);
    assert.ok(tool.inputSchema && tool.inputSchema.type === "object", `${tool.name} must expose an object inputSchema`);
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} should set readOnlyHint: true`);
    assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} should set destructiveHint: false`);
    assert.equal(tool.annotations?.idempotentHint, true, `${tool.name} should set idempotentHint: true`);
  }

  assert.equal(byName.get("audit_spdx_license")?.annotations?.openWorldHint, false);
  assert.equal(byName.get("scan_local_dependencies")?.annotations?.openWorldHint, false);
  assert.equal(byName.get("score_github_repo_health")?.annotations?.openWorldHint, true);
  assert.equal(byName.get("compare_github_repos")?.annotations?.openWorldHint, true);
  assert.equal(byName.get("search_github_ai_repos")?.annotations?.openWorldHint, true);

  await Promise.all([client.close(), server.close()]);
});

test("Offline tools (audit_spdx_license & scan_local_dependencies) execute with zero network calls", async () => {
  const forbidNetwork = async () => {
    throw new Error("Offline tools must never invoke fetch()");
  };

  const server = createRepoForAIServer({ fetchImpl: forbidNetwork });
  const client = new Client({ name: "offline-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const compound = await client.callTool({
    name: "audit_spdx_license",
    arguments: { spdx_id: "Apache-2.0 AND AGPL-3.0", label: "hybrid-pkg" },
  });
  assert.equal(compound.isError, undefined);
  const compoundText = compound.content[0]?.text ?? "";
  assert.match(compoundText, /hybrid-pkg/);
  assert.match(compoundText, /AGPL-3\.0/);
  assert.match(compoundText, /Commercial-Friendly \(Permissive\):\*\* No/);

  const bslTrap = await client.callTool({
    name: "audit_spdx_license",
    arguments: {
      spdx_id: "NOASSERTION",
      license_text: "Business Source License 1.1\nAdditional Use Grant: Non-production use only.",
    },
  });
  assert.equal(bslTrap.isError, undefined);
  const bslText = bslTrap.content[0]?.text ?? "";
  assert.match(bslText, /BSL-1\.1/);
  assert.match(bslText, /source_available/);

  const missingInput = await client.callTool({
    name: "audit_spdx_license",
    arguments: {},
  });
  assert.equal(missingInput.isError, true);

  const localScan = await client.callTool({
    name: "scan_local_dependencies",
    arguments: { project_path: process.cwd(), max_dependencies: 50 },
  });
  assert.equal(localScan.isError, undefined);
  const scanText = localScan.content[0]?.text ?? "";
  assert.match(scanText, /Local Project License & Dependency Audit/);
  assert.match(scanText, /`MIT`/);
  assert.match(scanText, /@modelcontextprotocol\/sdk/);

  const badPath = await client.callTool({
    name: "scan_local_dependencies",
    arguments: { project_path: "/nonexistent-repoforai-mcp-test-dir-12345" },
  });
  assert.equal(badPath.isError, true);

  // Oversized inputs are cleanly rejected by Zod max-length validation as structured isError responses
  const oversizedSpdx = await client.callTool({
    name: "audit_spdx_license",
    arguments: { spdx_id: "(".repeat(600) + "MIT" + ")".repeat(600) },
  });
  assert.equal(oversizedSpdx.isError, true);
  assert.match(oversizedSpdx.content[0]?.text ?? "", /1000/);

  const oversizedPath = await client.callTool({
    name: "scan_local_dependencies",
    arguments: { project_path: "/" + "a".repeat(4100) },
  });
  assert.equal(oversizedPath.isError, true);
  assert.match(oversizedPath.content[0]?.text ?? "", /4096/);

  const oversizedRepo = await client.callTool({
    name: "score_github_repo_health",
    arguments: { repo: "a/".padEnd(1005, "b") },
  });
  assert.equal(oversizedRepo.isError, true);
  assert.match(oversizedRepo.content[0]?.text ?? "", /1000/);

  const oversizedCompare = await client.callTool({
    name: "compare_github_repos",
    arguments: { repo_a: "a/b", repo_b: "a/".padEnd(1005, "c") },
  });
  assert.equal(oversizedCompare.isError, true);
  assert.match(oversizedCompare.content[0]?.text ?? "", /1000/);

  const oversizedQuery = await client.callTool({
    name: "search_github_ai_repos",
    arguments: { query: "q".repeat(1005) },
  });
  assert.equal(oversizedQuery.isError, true);
  assert.match(oversizedQuery.content[0]?.text ?? "", /1000/);

  // Deeply nested parens within Zod limit hit the SPDX parser depth guard safely
  const deepNested = await client.callTool({
    name: "audit_spdx_license",
    arguments: { spdx_id: "(".repeat(200) + "MIT" + ")".repeat(200) },
  });
  assert.equal(deepNested.isError, undefined);
  assert.match(deepNested.content[0]?.text ?? "", /unknown/i);

  // Verify the server remains healthy after schema rejections
  const afterOversize = await client.callTool({
    name: "audit_spdx_license",
    arguments: { spdx_id: "MIT" },
  });
  assert.equal(afterOversize.isError, undefined);
  assert.match(afterOversize.content[0]?.text ?? "", /Commercial-Friendly \(Permissive\):\*\* Yes/);

  await Promise.all([client.close(), server.close()]);
});

test("GitHub tools call GitHub REST API directly and compute health scores locally", async () => {
  const capturedUrls = [];
  const fixedNow = () => new Date("2026-12-10T00:00:00Z");

  const server = createRepoForAIServer({
    fetchImpl: createMockGitHubFetch(capturedUrls),
    now: fixedNow,
  });
  const client = new Client({ name: "github-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const scoreRes = await client.callTool({
    name: "score_github_repo_health",
    arguments: { repo: "acme/bsl-db" },
  });
  assert.equal(scoreRes.isError, undefined);
  const scoreText = scoreRes.content[0]?.text ?? "";
  assert.match(scoreText, /acme\/bsl-db/);
  assert.match(scoreText, /BSL-1\.1/);
  assert.match(scoreText, /Commercial-Friendly:\*\* No/);

  const compareRes = await client.callTool({
    name: "compare_github_repos",
    arguments: { repo_a: "acme/fast-llm", repo_b: "acme/agpl-agent" },
  });
  assert.equal(compareRes.isError, undefined);
  const compareText = compareRes.content[0]?.text ?? "";
  assert.match(compareText, /acme\/fast-llm vs acme\/agpl-agent/);
  assert.match(compareText, /Apache-2\.0/);
  assert.match(compareText, /AGPL-3\.0/);

  const searchRes = await client.callTool({
    name: "search_github_ai_repos",
    arguments: { query: "llm", commercial_only: true, limit: 5 },
  });
  assert.equal(searchRes.isError, undefined);
  const searchText = searchRes.content[0]?.text ?? "";
  assert.match(searchText, /acme\/fast-llm/);
  assert.doesNotMatch(searchText, /acme\/agpl-agent/);
  assert.doesNotMatch(searchText, /acme\/bsl-db/);

  const invalidSlugRes = await client.callTool({
    name: "score_github_repo_health",
    arguments: { repo: "../../etc/passwd" },
  });
  assert.equal(invalidSlugRes.isError, true);

  assert.ok(capturedUrls.length > 0);
  assert.ok(capturedUrls.every((u) => u.startsWith("https://api.github.com/")));

  await Promise.all([client.close(), server.close()]);
});

test("CLI --version, --help, and real stdio transport execute cleanly", async () => {
  const { stdout: versionOut } = await execFileAsync(process.execPath, ["dist/index.js", "--version"]);
  assert.equal(versionOut.trim(), SERVER_VERSION);

  const { stdout: helpOut } = await execFileAsync(process.execPath, ["dist/index.js", "--help"]);
  assert.match(helpOut, /GITHUB_TOKEN/);
  assert.match(helpOut, /REPOFORAI_TIMEOUT_MS/);
  assert.doesNotMatch(helpOut, /--endpoint/);
  assert.doesNotMatch(helpOut, /repoforai\.com\/mcp/);

  const client = new Client({ name: "stdio-test-client", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
  });

  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 5);
  assert.deepEqual(
    tools.map((t) => t.name),
    [...TOOL_NAMES]
  );

  const auditRes = await client.callTool({
    name: "audit_spdx_license",
    arguments: { spdx_id: "MIT OR Apache-2.0" },
  });
  assert.equal(auditRes.isError, undefined);
  assert.match(auditRes.content[0]?.text ?? "", /Commercial-Friendly \(Permissive\):\*\* Yes/);

  await client.close();
});
