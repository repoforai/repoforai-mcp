export const DEFAULT_ENDPOINT = "https://repoforai.com/mcp";
export const DEFAULT_TIMEOUT_MS = 15_000;
export const SERVER_VERSION = "1.0.0";

export interface McpTextContent {
  type: "text";
  text: string;
}

export interface RemoteToolCallResult {
  [key: string]: unknown;
  content: McpTextContent[];
  isError?: boolean;
}

export interface RemoteClientOptions {
  endpoint?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: string | number | null;
  result?: {
    content?: Array<{ type?: string; text?: string }>;
    isError?: boolean;
  };
  error?: {
    code?: number;
    message?: string;
  };
}

let requestCounter = 0;

function stripUndefined(args: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function callRemoteTool(
  toolName: string,
  args: Record<string, unknown>,
  options: RemoteClientOptions = {}
): Promise<RemoteToolCallResult> {
  const endpoint = options.endpoint ?? process.env.REPOFORAI_MCP_URL ?? DEFAULT_ENDPOINT;
  const timeoutMs =
    options.timeoutMs ??
    (Number(process.env.REPOFORAI_MCP_TIMEOUT_MS) > 0
      ? Number(process.env.REPOFORAI_MCP_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS);
  const fetchFn = options.fetchImpl ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": `repoforai-mcp/${SERVER_VERSION}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++requestCounter,
        method: "tools/call",
        params: {
          name: toolName,
          arguments: stripUndefined(args),
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `RepoForAI MCP upstream returned HTTP ${response.status} (${response.statusText || "error"}) from ${endpoint}.`,
          },
        ],
      };
    }

    const payload = (await response.json()) as JsonRpcResponse;

    if (payload.error) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `RepoForAI MCP error (${payload.error.code ?? "unknown"}): ${payload.error.message ?? "Request failed"}`,
          },
        ],
      };
    }

    const textBlocks: McpTextContent[] = (payload.result?.content ?? [])
      .filter((item): item is { type: "text"; text: string } => item.type === "text" && typeof item.text === "string")
      .map((item) => ({ type: "text", text: item.text }));

    if (textBlocks.length === 0) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `RepoForAI MCP returned an empty response for tool "${toolName}".`,
          },
        ],
      };
    }

    return {
      content: textBlocks,
      ...(payload.result?.isError ? { isError: true } : {}),
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Request to ${endpoint} timed out after ${timeoutMs}ms.`
        : err instanceof Error
          ? err.message
          : String(err);

    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Failed to reach RepoForAI MCP endpoint: ${message}`,
        },
      ],
    };
  } finally {
    clearTimeout(timer);
  }
}
