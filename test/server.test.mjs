import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { callRemoteTool, SERVER_VERSION } from "../dist/client.js";
import { createRepoForAIServer, TOOL_NAMES } from "../dist/server.js";

const execFileAsync = promisify(execFile);

test("callRemoteTool forwards JSON-RPC tools/call payload and returns text content", async () => {
  let capturedUrl = "";
  let capturedBody = "";

  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedBody = String(init?.body ?? "");
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [{ type: "text", text: "# RepoForAI Trending\n1. vllm-project/vllm" }],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const result = await callRemoteTool(
    "get_trending_ai_repos",
    { tab: "7d", commercial_only: true, limit: 3, category: undefined },
    { endpoint: "https://example.test/mcp", fetchImpl: mockFetch }
  );

  assert.equal(capturedUrl, "https://example.test/mcp");
  const parsed = JSON.parse(capturedBody);
  assert.equal(parsed.jsonrpc, "2.0");
  assert.equal(parsed.method, "tools/call");
  assert.deepEqual(parsed.params, {
    name: "get_trending_ai_repos",
    arguments: { tab: "7d", commercial_only: true, limit: 3 },
  });
  assert.equal(result.isError, undefined);
  assert.equal(result.content[0]?.text, "# RepoForAI Trending\n1. vllm-project/vllm");
});

test("callRemoteTool returns structured isError on HTTP failure", async () => {
  const mockFetch = async () => new Response("Service Unavailable", { status: 503, statusText: "Service Unavailable" });
  const result = await callRemoteTool("search_ai_repos", { query: "vllm" }, { fetchImpl: mockFetch });
  assert.equal(result.isError, true);
  assert.match(result.content[0]?.text ?? "", /HTTP 503/);
});

test("MCP server registers all 5 read-only tools and handles tool calls over InMemoryTransport", async () => {
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          content: [{ type: "text", text: `mock:${body.params.name}:${body.params.arguments.query}` }],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const server = createRepoForAIServer({ fetchImpl: mockFetch });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    [...TOOL_NAMES]
  );
  for (const tool of tools) {
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} should set readOnlyHint: true`);
    assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} should set destructiveHint: false`);
  }

  const response = await client.callTool({ name: "search_ai_repos", arguments: { query: "ollama", limit: 3 } });
  assert.equal(response.content[0]?.text, "mock:search_ai_repos:ollama");

  await Promise.all([client.close(), server.close()]);
});

test("CLI --version and --help exit cleanly and stdio transport lists all 5 tools", async () => {
  const { stdout: versionOut } = await execFileAsync(process.execPath, ["dist/index.js", "--version"]);
  assert.equal(versionOut.trim(), SERVER_VERSION);

  const { stdout: helpOut } = await execFileAsync(process.execPath, ["dist/index.js", "--help"]);
  assert.match(helpOut, /https:\/\/repoforai\.com\/mcp/);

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
  await client.close();
});
