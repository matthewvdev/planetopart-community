import { cardResource, cardTools, draftCard } from "./mcp-card.mjs";
// Stateless Streamable HTTP and stdio share the exact same request handler.
// No references to the cloud database, cookies, OAuth sessions, fetch or files.
import { callTool, instructions, toolList } from "./mcp-tools.mjs";
import { readLimited } from "../app/src/agent/transfer.ts";

const latest = "2026-07-28";
const legacy = ["2025-11-25", "2025-06-18", "2025-03-26"];
const supported = [latest, ...legacy];
const prefix = "io.modelcontextprotocol/";
const serverInfo = {
  name: "planetopart",
  title: "PlaneToPart",
  version: "1.0.0",
};
const capabilities = { tools: {}, resources: {} };
const tools = toolList.map((t) =>
  cardTools.has(t.name)
    ? { ...t, _meta: { ui: { resourceUri: cardResource.uri } } }
    : t,
);
const meta = { [prefix + "serverInfo"]: serverInfo };
export const maxRequest = 96 * 1024;
const dict = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const failure = (id, status, code, message, data) => ({
  status,
  body: {
    jsonrpc: "2.0",
    ...(id !== undefined ? { id } : {}),
    error: { code, message, ...(data ? { data } : {}) },
  },
});
function matches(value, actual) {
  if (value === null) return actual === undefined;
  if (value.startsWith("=?base64?") && value.endsWith("?=")) {
    try {
      const bytes = Uint8Array.from(atob(value.slice(9, -2)), (c) =>
        c.charCodeAt(0),
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes) === actual;
    } catch {
      return false;
    }
  }
  return value === actual;
}

export async function rpc(message, editor, headers) {
  const { method, id, params = {} } = dict(message) ? message : {};
  const validId =
    (typeof id === "string" && id.length <= 512) || Number.isSafeInteger(id);
  if (
    !dict(message) ||
    message.jsonrpc !== "2.0" ||
    typeof method !== "string" ||
    !method ||
    !dict(params) ||
    ("id" in message && !validId) ||
    "result" in message ||
    "error" in message
  )
    return failure(
      validId ? id : undefined,
      400,
      -32600,
      "Invalid JSON-RPC request.",
    );
  const info = params._meta;
  const version = info?.[prefix + "protocolVersion"];
  const httpVersion = headers?.get("MCP-Protocol-Version");
  const modern =
    method === "server/discover" ||
    version !== undefined ||
    httpVersion === latest;
  const requested = version ?? httpVersion;
  if (
    headers &&
    ((modern && (!httpVersion || version !== httpVersion)) ||
      ((modern || headers.has("Mcp-Method")) &&
        headers.get("Mcp-Method") !== method) ||
      ((modern || headers.has("Mcp-Name")) &&
        !matches(
          headers.get("Mcp-Name"),
          method === "tools/call" || method === "prompts/get"
            ? params.name
            : method === "resources/read"
              ? params.uri
              : undefined,
        )))
  )
    return failure(id, 400, -32020, "MCP headers do not match the request.");
  if (requested && !supported.includes(requested))
    return failure(id, 400, -32022, "Unsupported protocol version.", {
      supported,
      requested,
    });
  if (
    modern &&
    (version !== latest ||
      !dict(info?.[prefix + "clientInfo"]) ||
      typeof info[prefix + "clientInfo"].name !== "string" ||
      typeof info[prefix + "clientInfo"].version !== "string" ||
      !dict(info[prefix + "clientCapabilities"]))
  )
    return failure(
      id,
      400,
      -32602,
      "Include protocolVersion, clientInfo and clientCapabilities in _meta.",
    );
  if (id === undefined) {
    if (!method.startsWith("notifications/"))
      return failure(undefined, 400, -32600, "Requests require an ID.");
    return { status: 202 };
  }
  const ok = (result) => ({
    status: 200,
    body: {
      jsonrpc: "2.0",
      id,
      result: modern
        ? { resultType: "complete", _meta: meta, ...result }
        : result,
    },
  });
  // The 2026 schema requires cache hints on discovery, lists and resource
  // reads. Only static catalog data uses this path. Tool outputs (including
  // draft links and user input) must never be marked for reuse.
  const catalog = (value) =>
    ok(modern ? { ttlMs: 60000, cacheScope: "private", ...value } : value);
  if (method === "server/discover")
    return catalog({
      supportedVersions: supported,
      capabilities,
      instructions,
    });
  if (method === "initialize" && !modern) {
    if (typeof params.protocolVersion !== "string")
      return failure(id, 400, -32602, "Include a protocolVersion.");
    return ok({
      protocolVersion: legacy.includes(params.protocolVersion)
        ? params.protocolVersion
        : legacy[0],
      capabilities,
      serverInfo,
      instructions,
    });
  }
  if (method === "ping") return ok({});
  if (method === "tools/list") return catalog({ tools });
  if (method === "resources/list")
    return catalog({ resources: [cardResource] });
  if (method === "resources/templates/list")
    return catalog({ resourceTemplates: [] });
  if (method === "resources/read") {
    if (params.uri !== cardResource.uri)
      return failure(
        id,
        modern ? 404 : 200,
        -32002,
        "Unknown PlaneToPart resource.",
      );
    return catalog({ contents: [draftCard(editor)] });
  }
  if (method === "tools/call") {
    if (
      typeof params.name !== "string" ||
      !toolList.some((t) => t.name === params.name)
    )
      return failure(
        id,
        modern ? 400 : 200,
        -32602,
        "Unknown tool. Use tools/list to find a PlaneToPart tool.",
      );
    if (params.arguments !== undefined && !dict(params.arguments))
      return failure(
        id,
        modern ? 400 : 200,
        -32602,
        "Send tool arguments as an object.",
      );
    try {
      const result = await callTool(
        params.name,
        params.arguments === undefined ? {} : params.arguments,
        editor,
      );
      return ok({
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
        isError: false,
      });
    } catch (e) {
      // Bad model inputs are actionable tool results, not transport failures.
      const text =
        e instanceof Error && e.constructor === Error
          ? e.message.slice(0, 320)
          : "Cannot read this draft. Check names, sizes and the complete link.";
      return ok({ content: [{ type: "text", text }], isError: true });
    }
  }
  return failure(id, modern ? 404 : 200, -32601, "Method not found.");
}

export async function fromText(line, editor, headers) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return failure(undefined, 400, -32700, "Invalid JSON.");
  }
  return rpc(message, editor, headers);
}

export function trustedAddress(url, extraOrigin) {
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.username || url.password) return false;
  if (local) return url.protocol === "http:" || url.protocol === "https:";
  return (
    url.protocol === "https:" &&
    (url.origin === "https://build.planetopart.com" ||
      url.origin === extraOrigin)
  );
}
export async function mcp(request, env = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    Vary: "Origin",
  });
  const respond = ({ status, body }) =>
    body
      ? Response.json(body, { status, headers })
      : new Response(null, { status, headers });
  const deny = (status, text, code = -32600) =>
    respond(failure(undefined, status, code, text));
  if (
    !trustedAddress(url, env.MCP_EDITOR_ORIGIN) ||
    (origin !== null && origin !== url.origin)
  )
    return deny(403, "Origin not allowed.");
  if (url.search || !["/mcp", "/mcp/"].includes(url.pathname))
    return deny(400, "Use /mcp without query parameters.");
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
    );
    return respond({ status: 204 });
  }
  if (request.method !== "POST") {
    headers.set("Allow", "POST, OPTIONS");
    return deny(405, "Send MCP requests with POST.");
  }
  if (
    (request.headers.get("Content-Type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase() !== "application/json"
  )
    return deny(415, "Send an application/json request.");
  const accept = request.headers.get("Accept");
  if (
    accept &&
    !accept
      .split(",")
      .some((t) =>
        ["application/json", "*/*", "application/*"].includes(
          t.split(";")[0].trim().toLowerCase(),
        ),
      )
  )
    return deny(406, "Accept application/json responses.");
  if (!request.body) return deny(400, "Missing JSON request.", -32700);
  if (Number(request.headers.get("Content-Length")) > maxRequest)
    return deny(413, "Request exceeds 96 KiB.");
  if (env.MCP_LIMITER) {
    try {
      const response = await env.MCP_LIMITER.limit({
        key: "mcp:" + (request.headers.get("CF-Connecting-IP") || "unknown"),
      });
      if (!response.success) {
        headers.set("Retry-After", "60");
        return deny(429, "Wait one minute and retry.", -32000);
      }
    } catch {
      return deny(503, "Temporarily unavailable.", -32603);
    }
  }
  let bytes;
  try {
    bytes = await readLimited(request.body, maxRequest);
  } catch {
    return deny(413, "Request exceeds 96 KiB.");
  }
  let line;
  try {
    line = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return deny(400, "Use UTF-8 JSON.", -32700);
  }
  try {
    return respond(await fromText(line, url.origin + "/", request.headers));
  } catch {
    return deny(500, "Unable to complete this request.", -32603);
  }
}
