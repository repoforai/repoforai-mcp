import assert from "node:assert/strict";
import test from "node:test";
import {
  fetchGitHubRepoTelemetry,
  parseRepoSlug,
  searchGitHubRepos,
} from "../dist/github.js";
import {
  computeEngineeringHealth,
  formatRepoComparisonMarkdown,
  formatRepoHealthMarkdown,
  formatSearchResultsMarkdown,
  gradeFromScore,
  HEALTH_SCORE_FORMULA_VERSION,
  HEALTH_SCORE_SCOPE,
} from "../dist/health.js";

function makeJsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  });
}

test("parseRepoSlug accepts canonical owner/repo slugs and github.com URLs", () => {
  assert.deepEqual(parseRepoSlug("vllm-project/vllm"), {
    owner: "vllm-project",
    name: "vllm",
  });
  assert.deepEqual(parseRepoSlug("  ggml-org/llama.cpp  "), {
    owner: "ggml-org",
    name: "llama.cpp",
  });
  assert.deepEqual(parseRepoSlug("org_name/my-repo.git"), {
    owner: "org_name",
    name: "my-repo",
  });
  assert.deepEqual(parseRepoSlug("https://github.com/modelcontextprotocol/servers"), {
    owner: "modelcontextprotocol",
    name: "servers",
  });
  assert.deepEqual(parseRepoSlug("https://www.github.com/org-1/.github/"), {
    owner: "org-1",
    name: ".github",
  });
  assert.deepEqual(parseRepoSlug("github.com/openai/whisper.git"), {
    owner: "openai",
    name: "whisper",
  });
});

test("parseRepoSlug strictly rejects path traversal, encoded delimiters, and SSRF hosts", () => {
  const badInputs = [
    "",
    "   ",
    "onlyowner",
    "a/b/c",
    "../etc/passwd",
    "owner/../other",
    "owner/..",
    "owner/.",
    "./repo",
    "owner/%2e%2e",
    "owner/repo%2fadmin",
    "owner\\repo",
    "owner/repo?foo=bar",
    "owner/repo#readme",
    "-badowner/repo",
    "https://evil.com/owner/repo",
    "https://github.com.evil.com/owner/repo",
    "https://github.com@evil.com/owner/repo",
    "https://user:pass@github.com/owner/repo",
    "https://github.com:8443/owner/repo",
    "ftp://github.com/owner/repo",
    "https://github.com/owner/repo/issues/1",
    "https://github.com/topics/machine-learning",
  ];

  for (const input of badInputs) {
    assert.throws(
      () => parseRepoSlug(input),
      /Invalid/i,
      `Expected parseRepoSlug(${JSON.stringify(input)}) to throw`
    );
  }
});

test("fetchGitHubRepoTelemetry fetches repo, releases, and decoded license with expected headers", async () => {
  const requests = [];
  const recentReleaseDate = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const secondRecentDate = new Date(Date.now() - 40 * 86_400_000).toISOString();
  const oldReleaseDate = new Date(Date.now() - 150 * 86_400_000).toISOString();
  const mitText = "MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy...";

  const mockFetch = async (url, init) => {
    const urlStr = String(url);
    requests.push({ url: urlStr, headers: init?.headers ?? {} });

    if (urlStr.endsWith("/repos/vllm-project/vllm")) {
      return makeJsonResponse({
        full_name: "vllm-project/vllm",
        owner: { login: "vllm-project" },
        name: "vllm",
        html_url: "https://github.com/vllm-project/vllm",
        description: "High-throughput LLM serving engine",
        language: "Python",
        topics: ["llm", "inference"],
        stargazers_count: 45000,
        forks_count: 7200,
        open_issues_count: 910,
        archived: false,
        disabled: false,
        default_branch: "main",
        created_at: "2023-02-09T00:00:00Z",
        pushed_at: recentReleaseDate,
        updated_at: recentReleaseDate,
        license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" },
      });
    }

    if (urlStr.endsWith("/repos/vllm-project/vllm/releases?per_page=10")) {
      return makeJsonResponse([
        { tag_name: "v0.9.0-draft", draft: true, prerelease: false, published_at: recentReleaseDate },
        { tag_name: "v0.9.0-rc1", draft: false, prerelease: true, published_at: recentReleaseDate },
        { tag_name: "v0.8.5", draft: false, prerelease: false, published_at: recentReleaseDate },
        { tag_name: "v0.8.4", draft: false, prerelease: false, published_at: secondRecentDate },
        { tag_name: "v0.7.0", draft: false, prerelease: false, published_at: oldReleaseDate },
      ]);
    }

    if (urlStr.endsWith("/repos/vllm-project/vllm/license")) {
      return makeJsonResponse({
        encoding: "base64",
        content: Buffer.from(mitText, "utf8").toString("base64"),
        license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" },
      });
    }

    return makeJsonResponse({ message: "Not Found" }, 404);
  };

  const telemetry = await fetchGitHubRepoTelemetry("https://github.com/vllm-project/vllm", {
    token: "ghp_test_token_123",
    fetchImpl: mockFetch,
  });

  assert.equal(requests.length, 3);
  for (const req of requests) {
    assert.ok(req.url.startsWith("https://api.github.com/"));
    assert.equal(req.headers.Accept, "application/vnd.github+json");
    assert.equal(req.headers["X-GitHub-Api-Version"], "2022-11-28");
    assert.equal(req.headers["User-Agent"], "repoforai-mcp/2.2.0");
    assert.equal(req.headers.Authorization, "Bearer ghp_test_token_123");
  }

  assert.equal(telemetry.fullName, "vllm-project/vllm");
  assert.equal(telemetry.stars, 45000);
  assert.equal(telemetry.forks, 7200);
  assert.equal(telemetry.spdxId, "Apache-2.0");
  assert.equal(telemetry.latestReleaseTag, "v0.8.5");
  assert.equal(telemetry.latestReleaseAt, recentReleaseDate);
  // 3 non-draft releases within 90 days (v0.9.0-rc1, v0.8.5, v0.8.4)
  assert.equal(telemetry.releaseCount90d, 3);
  assert.equal(telemetry.licenseText, mitText);
});

test("fetchGitHubRepoTelemetry decodes NOASSERTION + BSL-1.1 license text and truncates >16KB safely", async () => {
  const bslHeader =
    "Business Source License 1.1\n\nLicensor: Example Corp\nLicensed Work: Example Engine\nAdditional Use Grant: Non-production use only.\nChange Date: 2029-01-01\nChange License: Apache License 2.0\n";
  const paddedBsl = `${bslHeader}${"A".repeat(25_000)}`;
  // Add line breaks like GitHub's base64 response
  const chunkedBase64 = Buffer.from(paddedBsl, "utf8")
    .toString("base64")
    .replace(/.{60}/g, "$&\n");

  const mockFetch = async (url) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/repos/example-org/bsl-engine")) {
      return makeJsonResponse({
        full_name: "example-org/bsl-engine",
        owner: { login: "example-org" },
        name: "bsl-engine",
        html_url: "https://github.com/example-org/bsl-engine",
        description: "Source-available engine",
        language: "Go",
        topics: ["ai"],
        stargazers_count: 5000,
        forks_count: 600,
        open_issues_count: 25,
        archived: false,
        disabled: false,
        default_branch: "main",
        created_at: "2024-01-01T00:00:00Z",
        pushed_at: "2026-05-28T00:00:00Z",
        updated_at: "2026-05-28T00:00:00Z",
        license: { spdx_id: "NOASSERTION", name: "Other" },
      });
    }
    if (urlStr.endsWith("/releases?per_page=10")) {
      return makeJsonResponse([], 200);
    }
    if (urlStr.endsWith("/license")) {
      return makeJsonResponse({
        encoding: "base64",
        content: chunkedBase64,
        license: { spdx_id: "NOASSERTION", name: "Other" },
      });
    }
    return makeJsonResponse({ message: "Not Found" }, 404);
  };

  const telemetry = await fetchGitHubRepoTelemetry("example-org/bsl-engine", {
    token: "",
    fetchImpl: mockFetch,
  });

  assert.equal(telemetry.spdxId, "NOASSERTION");
  assert.ok(telemetry.licenseText?.includes("Business Source License 1.1"));
  assert.ok(
    Buffer.byteLength(telemetry.licenseText ?? "", "utf8") <= 16 * 1024,
    "Decoded licenseText must be truncated to <= 16KB"
  );

  const health = computeEngineeringHealth(telemetry, new Date("2026-06-01T00:00:00Z"));
  assert.equal(health.license.category, "source_available");
  assert.equal(health.license.commercialFriendly, false);
  assert.equal(health.components.commercialLicenseClarity.score, 6);
});

test("fetchGitHubRepoTelemetry returns actionable errors on 404, 403/429 rate limits, and omits Authorization when unauthenticated", async () => {
  const prevToken = process.env.GITHUB_TOKEN;
  const prevGhToken = process.env.GH_TOKEN;
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;

  try {
    let seenHeaders = {};
    await assert.rejects(
      () =>
        fetchGitHubRepoTelemetry("missing-org/missing-repo", {
          fetchImpl: async (_url, init) => {
            seenHeaders = init?.headers ?? {};
            return makeJsonResponse({ message: "Not Found" }, 404);
          },
        }),
      (err) => {
        assert.match(err.message, /404/);
        assert.match(err.message, /missing-org\/missing-repo/);
        return true;
      }
    );
    assert.equal("Authorization" in seenHeaders, false, "Authorization header must be omitted without a token");

    const resetSec = Math.floor(Date.parse("2026-06-01T12:00:00.000Z") / 1000);
    await assert.rejects(
      () =>
        fetchGitHubRepoTelemetry("vllm-project/vllm", {
          fetchImpl: async () =>
            makeJsonResponse(
              { message: "API rate limit exceeded for 203.0.113.10." },
              403,
              {
                "x-ratelimit-remaining": "0",
                "x-ratelimit-reset": String(resetSec),
              }
            ),
        }),
      (err) => {
        assert.match(err.message, /rate limit/i);
        assert.match(err.message, /GITHUB_TOKEN/);
        assert.match(err.message, /5,000/);
        assert.match(err.message, /2026-06-01T12:00:00\.000Z/);
        return true;
      }
    );

    await assert.rejects(
      () =>
        fetchGitHubRepoTelemetry("vllm-project/vllm", {
          fetchImpl: async () =>
            makeJsonResponse({ message: "You have exceeded a secondary rate limit." }, 429),
        }),
      (err) => {
        assert.match(err.message, /HTTP 429/);
        assert.match(err.message, /GITHUB_TOKEN/);
        return true;
      }
    );
  } finally {
    if (prevToken !== undefined) process.env.GITHUB_TOKEN = prevToken;
    if (prevGhToken !== undefined) process.env.GH_TOKEN = prevGhToken;
  }
});

test("fetchGitHubRepoTelemetry tolerates missing releases/license endpoints and catches Apache-2.0 + AGPL component trap", async () => {
  const dualLicenseText =
    "Apache License\nVersion 2.0, January 2004\n\nNote: The Studio UI under studio/ is licensed separately under GNU Affero General Public License v3.0 (AGPL-3.0).";

  const mockFetch = async (url) => {
    const urlStr = String(url);
    if (urlStr.endsWith("/repos/org/dual-trap")) {
      return makeJsonResponse({
        full_name: "org/dual-trap",
        owner: { login: "org" },
        name: "dual-trap",
        html_url: "https://github.com/org/dual-trap",
        description: "Repo with component-scoped AGPL UI",
        language: "TypeScript",
        topics: ["ai"],
        stargazers_count: 1500,
        forks_count: 200,
        open_issues_count: 10,
        archived: false,
        disabled: false,
        default_branch: "main",
        created_at: "2025-01-01T00:00:00Z",
        pushed_at: "2026-05-29T00:00:00Z",
        updated_at: "2026-05-29T00:00:00Z",
        license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" },
      });
    }
    if (urlStr.endsWith("/releases?per_page=10")) {
      return makeJsonResponse({ message: "Not Found" }, 404);
    }
    if (urlStr.endsWith("/license")) {
      return makeJsonResponse({
        encoding: "base64",
        content: Buffer.from(dualLicenseText, "utf8").toString("base64"),
        license: { spdx_id: "Apache-2.0", name: "Apache License 2.0" },
      });
    }
    return makeJsonResponse({ message: "Not Found" }, 404);
  };

  const telemetry = await fetchGitHubRepoTelemetry("org/dual-trap", {
    token: "",
    fetchImpl: mockFetch,
  });
  assert.equal(telemetry.latestReleaseTag, null);
  assert.equal(telemetry.releaseCount90d, 0);

  const health = computeEngineeringHealth(telemetry, new Date("2026-06-01T00:00:00Z"));
  assert.equal(health.license.commercialFriendly, false);
  assert.equal(health.license.dualOrComponentScoped, true);
  assert.ok(health.components.commercialLicenseClarity.score < 20);
  assert.ok(health.notes.some((n) => /component-scoped|AGPL/i.test(n)));
});

test("searchGitHubRepos builds sanitized query qualifiers and clamps limit to 1..20", async () => {
  let capturedUrl = "";

  const mockFetch = async (url) => {
    capturedUrl = String(url);
    return makeJsonResponse({
      items: [
        {
          full_name: "acme/agent-sdk",
          owner: { login: "acme" },
          name: "agent-sdk",
          html_url: "https://github.com/acme/agent-sdk",
          description: "Local MCP agent SDK",
          language: "TypeScript",
          topics: ["mcp", "ai"],
          stargazers_count: 3200,
          forks_count: 420,
          open_issues_count: 18,
          archived: false,
          disabled: false,
          default_branch: "main",
          created_at: "2025-01-01T00:00:00Z",
          pushed_at: "2026-05-30T00:00:00Z",
          updated_at: "2026-05-30T00:00:00Z",
          license: { spdx_id: "MIT", name: "MIT License" },
        },
      ],
    });
  };

  const results = await searchGitHubRepos(
    {
      query: "mcp agent",
      language: "TypeScript",
      minStars: 500,
      pushedWithinDays: 90,
      limit: 99,
    },
    { fetchImpl: mockFetch }
  );

  const parsed = new URL(capturedUrl);
  assert.equal(parsed.pathname, "/search/repositories");
  assert.equal(parsed.searchParams.get("per_page"), "20");
  assert.equal(parsed.searchParams.get("sort"), "stars");
  const q = parsed.searchParams.get("q") ?? "";
  assert.match(q, /\bmcp agent\b/);
  assert.match(q, /\barchived:false\b/);
  assert.match(q, /\blanguage:TypeScript\b/);
  assert.match(q, /\bstars:>=500\b/);
  assert.match(q, /\bpushed:>=\d{4}-\d{2}-\d{2}\b/);

  assert.equal(results.length, 1);
  assert.equal(results[0].fullName, "acme/agent-sdk");
  assert.equal(results[0].spdxId, "MIT");
});

function makeBaseTelemetry(overrides = {}) {
  return {
    fullName: "org/sample-ai",
    owner: "org",
    name: "sample-ai",
    htmlUrl: "https://github.com/org/sample-ai",
    description: "Deterministic test repository",
    language: "TypeScript",
    topics: ["ai", "mcp"],
    stars: 20000,
    forks: 3500,
    openIssues: 42,
    archived: false,
    disabled: false,
    defaultBranch: "main",
    createdAt: "2024-01-01T00:00:00Z",
    pushedAt: "2026-05-29T00:00:00Z",
    updatedAt: "2026-05-29T00:00:00Z",
    spdxId: "MIT",
    licenseName: "MIT License",
    licenseText: null,
    latestReleaseTag: "v2.4.0",
    latestReleaseAt: "2026-05-20T00:00:00Z",
    releaseCount90d: 4,
    ...overrides,
  };
}

test("computeEngineeringHealth scores active permissive A+, AGPL, BSL-1.1, and stale/archived repos deterministically", () => {
  const fixedNow = new Date("2026-06-01T00:00:00Z");

  // 1. Active permissive A+ repo
  const activeMit = makeBaseTelemetry();
  const mitHealth = computeEngineeringHealth(activeMit, fixedNow);
  const mitHealthRepeat = computeEngineeringHealth(activeMit, fixedNow);
  assert.deepEqual(mitHealth, mitHealthRepeat, "Score computation must be deterministic");
  assert.equal(mitHealth.formulaVersion, HEALTH_SCORE_FORMULA_VERSION);
  assert.equal(mitHealth.components.maintenance.score, 35);
  assert.equal(mitHealth.components.forkAdoption.score, 25);
  assert.equal(mitHealth.components.releaseCadence.score, 20);
  assert.equal(mitHealth.components.commercialLicenseClarity.score, 20);
  assert.equal(mitHealth.value, 100);
  assert.equal(mitHealth.grade, "A+");
  assert.equal(mitHealth.license.commercialFriendly, true);

  // 2. AGPL-3.0 repo (strong copyleft -> 11/20 license clarity)
  const agplRepo = makeBaseTelemetry({
    fullName: "org/agpl-engine",
    spdxId: "AGPL-3.0",
    licenseName: "GNU Affero General Public License v3.0",
  });
  const agplHealth = computeEngineeringHealth(agplRepo, fixedNow);
  assert.equal(agplHealth.license.category, "copyleft");
  assert.equal(agplHealth.license.commercialFriendly, false);
  assert.equal(agplHealth.components.commercialLicenseClarity.score, 11);
  assert.equal(agplHealth.value, 91);
  assert.equal(agplHealth.grade, "A");
  assert.ok(agplHealth.notes.some((n) => /Commercial license caution/i.test(n)));

  // 3. BSL-1.1 source-available repo hidden behind NOASSERTION
  const bslRepo = makeBaseTelemetry({
    fullName: "org/bsl-platform",
    stars: 4000,
    forks: 300,
    spdxId: "NOASSERTION",
    licenseName: "Other",
    licenseText:
      "Business Source License 1.1\nLicensed Work: BSL Platform\nAdditional Use Grant: Internal evaluation only.",
  });
  const bslHealth = computeEngineeringHealth(bslRepo, fixedNow);
  assert.equal(bslHealth.license.category, "source_available");
  assert.equal(bslHealth.license.commercialFriendly, false);
  assert.equal(bslHealth.components.commercialLicenseClarity.score, 6);
  assert.ok(bslHealth.value < mitHealth.value);

  // 4. Stale & archived repo -> maintenance 0/35, low grade C, clear archived warning
  const archivedRepo = makeBaseTelemetry({
    fullName: "org/legacy-archived",
    stars: 400,
    forks: 15,
    archived: true,
    pushedAt: "2024-01-10T00:00:00Z",
    latestReleaseTag: null,
    latestReleaseAt: null,
    releaseCount90d: 0,
    spdxId: null,
    licenseName: null,
  });
  const archivedHealth = computeEngineeringHealth(archivedRepo, fixedNow);
  assert.equal(archivedHealth.components.maintenance.score, 0);
  assert.equal(archivedHealth.components.releaseCadence.score, 6);
  assert.equal(archivedHealth.components.commercialLicenseClarity.score, 6);
  assert.equal(archivedHealth.grade, "C");
  assert.ok(archivedHealth.notes.some((n) => /archived/i.test(n)));

  // 5. Rolling-main active repo without GitHub Releases earns 11/20 release partial credit
  const rollingRepo = makeBaseTelemetry({
    latestReleaseTag: null,
    latestReleaseAt: null,
    releaseCount90d: 0,
  });
  const rollingHealth = computeEngineeringHealth(rollingRepo, fixedNow);
  assert.equal(rollingHealth.components.releaseCadence.score, 11);
});

test("Engineering Health v1.1 grade cutoffs match hosted RepoForAI at boundaries 88, 89, 91, 92 and lower tiers", () => {
  assert.equal(HEALTH_SCORE_FORMULA_VERSION, "1.1");

  // Direct boundary checks (Feedback #221: 88, 89, 91 must be A; 92+ is A+)
  assert.equal(gradeFromScore(100), "A+");
  assert.equal(gradeFromScore(92), "A+");
  assert.equal(gradeFromScore(91), "A");
  assert.equal(gradeFromScore(89), "A");
  assert.equal(gradeFromScore(88), "A");
  assert.equal(gradeFromScore(76), "A");
  assert.equal(gradeFromScore(75), "B+");
  assert.equal(gradeFromScore(64), "B+");
  assert.equal(gradeFromScore(63), "B");
  assert.equal(gradeFromScore(50), "B");
  assert.equal(gradeFromScore(49), "C");
  assert.equal(gradeFromScore(0), "C");

  // End-to-end fixed-input telemetry hitting exact scores 89 (GPL-3.0) and 91 (AGPL-3.0) -> A, vs 92+ -> A+
  const fixedNow = new Date("2026-06-01T00:00:00Z");
  const gplScore89 = computeEngineeringHealth(
    makeBaseTelemetry({
      fullName: "Comfy-Org/ComfyUI",
      stars: 100000,
      forks: 11000, // forkScale=16 + ratioBonus(0.11>=0.08)=7 => 23; 35+23+20+11 = 89
      spdxId: "GPL-3.0",
      licenseName: "GNU General Public License v3.0",
    }),
    fixedNow
  );
  assert.equal(gplScore89.formulaVersion, "1.1");
  assert.equal(gplScore89.value, 89);
  assert.equal(gplScore89.grade, "A");

  const permissiveScore92 = computeEngineeringHealth(
    makeBaseTelemetry({
      fullName: "acme/permissive-92",
      stars: 10000,
      // pushed 3d ago (35) + forks=500 (log10(501)*4.5=12 + ratio 0.05>=0.04 -> 5 => 17) + release 12d ago (20) + MIT (20) = 92
      forks: 500,
      spdxId: "MIT",
      licenseName: "MIT License",
    }),
    fixedNow
  );
  assert.equal(permissiveScore92.value, 92);
  assert.equal(permissiveScore92.grade, "A+");
});

test("fetchGitHubRepoTelemetry follows explicit in-repo referenced license paths (Langfuse #228) without extra calls for single-LICENSE repos", async () => {
  const rootLangfuseLicense = [
    "Copyright (c) 2023-2026 ClickHouse, Inc.",
    "",
    "Portions of this software are licensed as follows:",
    "",
    '- All content that resides under the "ee/", "web/src/ee/", "worker/src/ee/", and/or "packages/shared/src/server/ee/" directories of this repository, if these directories exist, is licensed under the license defined in "ee/LICENSE".',
    "- All third party components incorporated into the Langfuse Software are licensed under the original license provided by the owner of the applicable component.",
    '- Content outside of the above mentioned directories or restrictions above is available under the "MIT Expat" license as defined below.',
    "",
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
    'of this software and associated documentation files (the "Software"), to deal',
    "in the Software without restriction, including without limitation the rights",
    "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
    "copies of the Software, and to permit persons to whom the Software is",
    "furnished to do so, subject to the following conditions:",
  ].join("\n");

  const eeLicense = [
    "Langfuse Enterprise license (the 'Enterprise License' or 'EE license')",
    "This software may only be used if you have agreed to the applicable agreement",
    "and otherwise have a valid Langfuse Enterprise License.",
    "Subject to the foregoing, it is forbidden to copy, merge, publish, distribute, sublicense, and/or sell the Software.",
  ].join("\n");

  const makeMock = (eeStatus) => {
    const urls = [];
    const fetchImpl = async (url) => {
      const urlStr = String(url);
      urls.push(urlStr);
      if (urlStr.endsWith("/repos/langfuse/langfuse")) {
        return makeJsonResponse({
          full_name: "langfuse/langfuse",
          owner: { login: "langfuse" },
          name: "langfuse",
          html_url: "https://github.com/langfuse/langfuse",
          description: "Open source AI engineering platform",
          language: "TypeScript",
          topics: ["observability"],
          stargazers_count: 38806,
          forks_count: 4498,
          open_issues_count: 100,
          archived: false,
          disabled: false,
          default_branch: "main",
          created_at: "2023-01-01T00:00:00Z",
          pushed_at: "2026-12-19T02:00:00Z",
          updated_at: "2026-12-19T02:00:00Z",
          license: { spdx_id: "NOASSERTION", name: "Other" },
        });
      }
      if (urlStr.endsWith("/releases?per_page=10")) {
        return makeJsonResponse([
          {
            tag_name: "v4.101.0",
            draft: false,
            prerelease: false,
            published_at: "2026-12-20T02:00:00Z",
          },
        ]);
      }
      if (urlStr.endsWith("/repos/langfuse/langfuse/license")) {
        return makeJsonResponse({
          encoding: "base64",
          content: Buffer.from(rootLangfuseLicense, "utf8").toString("base64"),
          license: { spdx_id: "NOASSERTION", name: "Other" },
        });
      }
      if (urlStr.endsWith("/repos/langfuse/langfuse/contents/ee/LICENSE")) {
        if (eeStatus === 200) {
          return makeJsonResponse({
            encoding: "base64",
            content: Buffer.from(eeLicense, "utf8").toString("base64"),
          });
        }
        return makeJsonResponse({ message: "Not Found" }, eeStatus);
      }
      return makeJsonResponse({ message: "Not Found" }, 404);
    };
    return { urls, fetchImpl };
  };

  const fixedNow = new Date("2026-12-22T02:00:00Z");

  // 1. Resolved root LICENSE + ee/LICENSE -> 11/20 license, 89/A total, commercialFriendly=false
  const resolvedMock = makeMock(200);
  const resolvedTel = await fetchGitHubRepoTelemetry("langfuse/langfuse", {
    fetchImpl: resolvedMock.fetchImpl,
  });
  assert.ok(resolvedMock.urls.some((u) => u.endsWith("/contents/ee/LICENSE")));
  const resolvedHealth = computeEngineeringHealth(resolvedTel, fixedNow);
  assert.equal(resolvedHealth.components.commercialLicenseClarity.score, 11);
  assert.equal(resolvedHealth.value, 89);
  assert.equal(resolvedHealth.grade, "A");
  assert.equal(resolvedHealth.license.commercialFriendly, false);
  assert.equal(resolvedHealth.license.dualOrComponentScoped, true);
  assert.ok(resolvedHealth.license.warnings.some((w) => w.includes("ee/LICENSE")));

  // 2. Unresolved ee/LICENSE (404) -> scope unresolved warning, 11/20, not commercialFriendly
  const unresolvedMock = makeMock(404);
  const unresolvedTel = await fetchGitHubRepoTelemetry("langfuse/langfuse", {
    fetchImpl: unresolvedMock.fetchImpl,
  });
  const unresolvedHealth = computeEngineeringHealth(unresolvedTel, fixedNow);
  assert.equal(unresolvedHealth.license.commercialFriendly, false);
  assert.equal(unresolvedHealth.license.dualOrComponentScoped, true);
  assert.equal(unresolvedHealth.components.commercialLicenseClarity.score, 11);
  assert.ok(unresolvedHealth.license.warnings.some((w) => /scope unresolved/i.test(w) && w.includes("ee/LICENSE")));

  // 3. NOASSERTION with no text -> 6/20, commercialFriendly=false
  const emptyNoAssertion = computeEngineeringHealth(
    makeBaseTelemetry({
      spdxId: "NOASSERTION",
      licenseName: "Other",
      licenseText: null,
    }),
    fixedNow
  );
  assert.equal(emptyNoAssertion.components.commercialLicenseClarity.score, 6);
  assert.equal(emptyNoAssertion.license.commercialFriendly, false);
});

test("Markdown formatters render clear health, comparison, and search reports with scope disclaimer", () => {
  const fixedNow = new Date("2026-06-01T00:00:00Z");
  const repoA = makeBaseTelemetry({ fullName: "acme/fast-llm", spdxId: "Apache-2.0" });
  const healthA = computeEngineeringHealth(repoA, fixedNow);

  const repoB = makeBaseTelemetry({
    fullName: "acme/legacy-agpl",
    stars: 8000,
    forks: 500,
    archived: true,
    pushedAt: "2024-03-01T00:00:00Z",
    spdxId: "AGPL-3.0",
    latestReleaseTag: "v1.0.0",
    latestReleaseAt: "2024-03-01T00:00:00Z",
    releaseCount90d: 0,
  });
  const healthB = computeEngineeringHealth(repoB, fixedNow);

  const singleMd = formatRepoHealthMarkdown(repoA, healthA);
  assert.match(singleMd, /acme\/fast-llm/);
  assert.match(singleMd, /100\/100 \(A\+\)/);
  assert.ok(singleMd.includes(HEALTH_SCORE_SCOPE));
  assert.ok(!singleMd.includes("repoforai.com"), "Health report must not depend on or link repoforai.com");

  const compareMd = formatRepoComparisonMarkdown(
    { telemetry: repoA, health: healthA },
    { telemetry: repoB, health: healthB }
  );
  assert.match(compareMd, /Repository Comparison: acme\/fast-llm vs acme\/legacy-agpl/);
  assert.match(compareMd, /Higher Engineering Health/);
  assert.match(compareMd, /Commercial Licensing/);
  assert.match(compareMd, /Maintenance Risk/);
  assert.ok(compareMd.includes(HEALTH_SCORE_SCOPE));

  const searchMd = formatSearchResultsMarkdown(
    "llm serving",
    [
      { telemetry: repoA, health: healthA },
      { telemetry: repoB, health: healthB },
    ],
    false
  );
  assert.match(searchMd, /GitHub Repository Search: "llm serving"/);
  assert.match(searchMd, /acme\/fast-llm/);
  assert.match(searchMd, /acme\/legacy-agpl/);
  assert.ok(searchMd.includes(HEALTH_SCORE_SCOPE));

  const emptyCommercialMd = formatSearchResultsMarkdown("obscure-query", [], true);
  assert.match(emptyCommercialMd, /Commercial-Friendly Only/);
  assert.match(emptyCommercialMd, /No commercial-friendly GitHub repositories matched/);
});

test("computeEngineeringHealth and formatters sanitize NaN, negative, Infinity, and empty-string telemetry", () => {
  const fixedNow = new Date("2026-06-01T00:00:00Z");

  const nanNegRepo = makeBaseTelemetry({
    fullName: "acme/weird-metrics",
    stars: Number.NaN,
    forks: -50,
    openIssues: Number.NaN,
    releaseCount90d: Number.POSITIVE_INFINITY,
    spdxId: "",
    licenseName: "",
    licenseText: null,
    language: "   ",
    latestReleaseTag: "  ",
  });
  const nanNegHealth = computeEngineeringHealth(nanNegRepo, fixedNow);
  assert.ok(Number.isFinite(nanNegHealth.value));
  assert.equal(nanNegHealth.components.forkAdoption.score, 1);

  const singleMd = formatRepoHealthMarkdown(nanNegRepo, nanNegHealth);
  assert.ok(!singleMd.includes("NaN"), `Unexpected NaN in markdown:\n${singleMd}`);
  assert.ok(!singleMd.includes("Infinity"), `Unexpected Infinity in markdown:\n${singleMd}`);
  assert.match(singleMd, /0 stars · 0 forks \(0\.0% fork\/star ratio\)/);
  assert.match(singleMd, /0 forks \(0\.0% of stars\)/);
  assert.match(singleMd, /- \*\*Detected SPDX:\*\* Unknown/);
  assert.match(singleMd, /\| Unknown \(Unknown \/ Custom\) \|/);
  assert.match(singleMd, /- \*\*Primary Language:\*\* Unspecified/);

  const infRepo = makeBaseTelemetry({
    fullName: "acme/infinity-metrics",
    stars: Number.POSITIVE_INFINITY,
    forks: Number.POSITIVE_INFINITY,
    spdxId: "   ",
    licenseText: null,
  });
  const infHealth = computeEngineeringHealth(infRepo, fixedNow);
  assert.ok(Number.isFinite(infHealth.value));
  assert.equal(infHealth.components.forkAdoption.score, 1);

  const compareMd = formatRepoComparisonMarkdown(
    { telemetry: nanNegRepo, health: nanNegHealth },
    { telemetry: infRepo, health: infHealth }
  );
  assert.ok(!compareMd.includes("NaN"));
  assert.match(compareMd, /\| SPDX License \| Unknown \| Unknown \|/);
  assert.match(compareMd, /\| Forks \| 0 \(0\.0%\) \| 0 \(0\.0%\) \|/);

  const searchMd = formatSearchResultsMarkdown(
    "weird",
    [{ telemetry: nanNegRepo, health: nanNegHealth }],
    false
  );
  assert.ok(!searchMd.includes("NaN"));
  assert.match(searchMd, /\| Unknown \(Unknown \/ Custom\) \|/);
});

test("fetchGitHubRepoTelemetry enforces timeout during slow body reads and cancels unread optional error bodies", async () => {
  // 1. Slow 200 OK body read aborts at timeoutMs and cancels stream
  let streamCancelled = false;
  await assert.rejects(
    () =>
      fetchGitHubRepoTelemetry("acme/slow-body", {
        timeoutMs: 100,
        fetchImpl: async () => {
          const hangingStream = new ReadableStream({
            start() {
              // Never enqueues or closes
            },
            cancel() {
              streamCancelled = true;
            },
          });
          return new Response(hangingStream, {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }),
    /timed out after 100ms/i
  );
  assert.equal(streamCancelled, true, "Hanging 200 body stream should be cancelled on timeout");

  // 2. Slow error body read (HTTP 500) also aborts cleanly at timeoutMs
  let errStreamCancelled = false;
  await assert.rejects(
    () =>
      fetchGitHubRepoTelemetry("acme/slow-error-body", {
        timeoutMs: 100,
        fetchImpl: async () => {
          const hangingStream = new ReadableStream({
            start() {},
            cancel() {
              errStreamCancelled = true;
            },
          });
          return new Response(hangingStream, { status: 500 });
        },
      }),
    /timed out after 100ms/i
  );
  assert.equal(errStreamCancelled, true, "Hanging 500 error body stream should be cancelled on timeout");

  // 3. Optional /releases and /license 404 responses cancel their unread error bodies cleanly
  let optionalCancelledCount = 0;
  const telemetry = await fetchGitHubRepoTelemetry("acme/no-releases-no-license", {
    timeoutMs: 2000,
    fetchImpl: async (url) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/repos/acme/no-releases-no-license")) {
        return makeJsonResponse({
          full_name: "acme/no-releases-no-license",
          owner: { login: "acme" },
          name: "no-releases-no-license",
          html_url: "https://github.com/acme/no-releases-no-license",
          description: "Minimal repo",
          language: "Rust",
          topics: [],
          stargazers_count: 10,
          forks_count: 2,
          open_issues_count: 0,
          archived: false,
          disabled: false,
          default_branch: "main",
          created_at: "2026-01-01T00:00:00Z",
          pushed_at: "2026-05-30T00:00:00Z",
          updated_at: "2026-05-30T00:00:00Z",
          license: null,
        });
      }
      const unreadStream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"message":"Not Found"}'));
        },
        cancel() {
          optionalCancelledCount += 1;
        },
      });
      return new Response(unreadStream, {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  assert.equal(telemetry.latestReleaseTag, null);
  assert.equal(telemetry.licenseText, null);
  assert.equal(
    optionalCancelledCount,
    2,
    "Unread 404 response bodies for optional /releases and /license should be cancelled"
  );
});
