// HTTP layer of the a2acards.com A2A agent: the JSON-RPC and HTTP+JSON
// bindings at /a2a/v1. worker/index.js routes /a2a requests here.

import {
  A2AError,
  SITE_ORIGIN,
  SUPPORTED_VERSION,
  checkVersion,
  emptyTaskList,
  handleSendMessage,
} from "./a2a-agent.js";

export const MAX_BODY_BYTES = 64 * 1024;
export const A2A_BASE_PATH = "/a2a/v1";
const INDEX_TTL_MS = 5 * 60 * 1000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, A2A-Version, A2A-Extensions",
  "Access-Control-Max-Age": "86400",
};

function json(body, status = 200, contentType = "application/json", extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": `${contentType}; charset=utf-8`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...CORS_HEADERS,
      ...extra,
    },
  });
}

let cachedSummary = null;

/** Reads a JSON file from the deployed static assets. */
function assetLoader(env) {
  return async (path) => {
    if (path === "/registry/summary.json" && cachedSummary && Date.now() - cachedSummary.at < INDEX_TTL_MS) {
      return cachedSummary.value;
    }
    const response = await env.ASSETS.fetch(new Request(new URL(path, SITE_ORIGIN)));
    if (response.status === 404) return null;
    if (!response.ok) throw new A2AError("internal", "The registry data is unavailable.");
    const value = await response.json();
    if (path === "/registry/summary.json") cachedSummary = { at: Date.now(), value };
    return value;
  };
}

/** Reads the request body as JSON, enforcing the size limit. */
async function readJsonBody(request) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_BODY_BYTES) throw new A2AError("invalidRequest", "The request body is larger than 64 KiB.");
  const reader = request.body?.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.byteLength > MAX_BODY_BYTES - size) {
          await reader.cancel().catch(() => {});
          throw new A2AError("invalidRequest", "The request body is larger than 64 KiB.");
        }
        bytes.set(value, size);
        size += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
  } catch {
    throw new A2AError("parse", "The request body is not valid JSON.");
  }
}

function requestedVersion(request, url) {
  return request.headers.get("A2A-Version") ?? url.searchParams.get("A2A-Version") ?? "";
}

function context(env) {
  return { loadJson: assetLoader(env), newId: () => crypto.randomUUID() };
}

// ---------------------------------------------------------------- JSON-RPC

const TASK_METHODS = new Set(["GetTask", "CancelTask", "SubscribeToTask"]);
const PUSH_METHODS = new Set([
  "CreateTaskPushNotificationConfig",
  "GetTaskPushNotificationConfig",
  "ListTaskPushNotificationConfigs",
  "DeleteTaskPushNotificationConfig",
]);

async function runJsonRpcMethod(method, params, env) {
  switch (method) {
    case "SendMessage":
      return handleSendMessage(params ?? {}, context(env));
    case "SendStreamingMessage":
      throw new A2AError("unsupportedOperation", "This agent does not stream (capabilities.streaming is false). Use SendMessage.");
    case "ListTasks":
      return emptyTaskList(params);
    case "GetExtendedAgentCard":
      throw new A2AError("extendedCardNotConfigured", "This agent has no extended Agent Card.");
    default:
      if (TASK_METHODS.has(method)) {
        const taskId = params && typeof params === "object" ? params.id ?? params.taskId : undefined;
        throw new A2AError("taskNotFound", "This agent keeps no tasks; SendMessage answers with a Message.", {
          taskId: typeof taskId === "string" ? taskId.slice(0, 200) : undefined,
        });
      }
      if (PUSH_METHODS.has(method)) throw new A2AError("pushNotSupported", "This agent does not send push notifications.");
      if (method.includes("/")) {
        throw new A2AError(
          "versionNotSupported",
          `"${method.slice(0, 40)}" is an A2A 0.3 method. This agent implements A2A ${SUPPORTED_VERSION}; use SendMessage.`,
          { supportedVersions: SUPPORTED_VERSION },
        );
      }
      throw new A2AError("methodNotFound", `Unknown method "${method.slice(0, 60)}".`);
  }
}

// A2A errors carry a google.rpc.ErrorInfo in `error.data` (A2A 1.0, section 9.5).
function rpcError(id, error) {
  const details = error.details();
  return json({
    jsonrpc: "2.0",
    id,
    error: { code: error.code, message: error.message, ...(details.length ? { data: details } : {}) },
  });
}

export async function handleJsonRpc(request, env, url) {
  if (request.method !== "POST") {
    return json(
      { error: "Send A2A JSON-RPC requests with POST.", agentCard: `${SITE_ORIGIN}/.well-known/agent-card.json` },
      405,
      "application/json",
      { Allow: "POST, OPTIONS" },
    );
  }
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return rpcError(null, error instanceof A2AError ? error : new A2AError("parse", "Invalid JSON."));
  }
  if (Array.isArray(body)) {
    return rpcError(null, new A2AError("invalidRequest", "Batch requests are not supported."));
  }
  const validId = body && (typeof body.id === "string" || typeof body.id === "number" || body.id === null);
  const id = validId ? body.id : null;
  if (!body || typeof body !== "object" || body.jsonrpc !== "2.0" || typeof body.method !== "string" || !validId) {
    return rpcError(id, new A2AError("invalidRequest", "Expected a JSON-RPC 2.0 request with jsonrpc, id and method."));
  }
  try {
    checkVersion(requestedVersion(request, url));
    const result = await runJsonRpcMethod(body.method, body.params, env);
    return json({ jsonrpc: "2.0", id, result });
  } catch (error) {
    if (error instanceof A2AError) return rpcError(id, error);
    console.error("a2a jsonrpc", error);
    return rpcError(id, new A2AError("internal", "Internal error."));
  }
}

// ---------------------------------------------------------------- HTTP+JSON

// HTTP+JSON errors use the google.rpc.Status envelope with ErrorInfo details,
// so A2A 1.0 clients can read the reason, for example TASK_NOT_FOUND.
function errorEnvelope(status, grpcStatus, message, details = [], headers = {}) {
  return json({ error: { code: status, status: grpcStatus, message, details } }, status, "application/json", headers);
}

function restError(error) {
  return errorEnvelope(error.status, error.grpcStatus, error.message, error.details());
}

function methodNotAllowed(allow) {
  return errorEnvelope(405, "UNIMPLEMENTED", `Use ${allow}.`, [], { Allow: `${allow}, OPTIONS` });
}

export async function handleRest(request, env, url, path) {
  try {
    checkVersion(requestedVersion(request, url));
    if (path === "/message:send") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      const body = await readJsonBody(request);
      return json(await handleSendMessage(body, context(env)), 200, "application/a2a+json");
    }
    if (path === "/message:stream") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      throw new A2AError("unsupportedOperation", "This agent does not stream (capabilities.streaming is false). Use /message:send.");
    }
    if (path === "/tasks") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return json(emptyTaskList({ pageSize: url.searchParams.get("pageSize") ?? undefined }), 200, "application/a2a+json");
    }
    if (/^\/tasks\/[^/]+\/pushNotificationConfigs(\/[^/]+)?$/.test(path)) {
      throw new A2AError("pushNotSupported", "This agent does not send push notifications.");
    }
    const taskPath = /^\/tasks\/([^/:]+)(?::(?:cancel|subscribe))?$/.exec(path);
    if (taskPath) {
      let taskId = taskPath[1];
      try {
        taskId = decodeURIComponent(taskId);
      } catch {
        // keep the raw path segment
      }
      throw new A2AError("taskNotFound", "This agent keeps no tasks; /message:send answers with a Message.", {
        taskId: taskId.slice(0, 200),
      });
    }
    if (path === "/extendedAgentCard") {
      throw new A2AError("extendedCardNotConfigured", "This agent has no extended Agent Card.");
    }
    return errorEnvelope(404, "NOT_FOUND", "Unknown A2A HTTP+JSON operation.");
  } catch (error) {
    if (error instanceof A2AError) return restError(error);
    console.error("a2a rest", error);
    return restError(new A2AError("internal", "Internal error."));
  }
}

// ---------------------------------------------------------------- entry

function describeEndpoint() {
  return json({
    name: "A2A Cards Registry agent",
    protocolVersion: SUPPORTED_VERSION,
    agentCard: `${SITE_ORIGIN}/.well-known/agent-card.json`,
    interfaces: [
      { protocolBinding: "JSONRPC", url: `${SITE_ORIGIN}${A2A_BASE_PATH}`, usage: "POST a JSON-RPC 2.0 request" },
      { protocolBinding: "HTTP+JSON", url: `${SITE_ORIGIN}${A2A_BASE_PATH}`, usage: "POST /message:send under this URL" },
    ],
    documentation: `${SITE_ORIGIN}/guides/call-the-a2acards-agent/`,
  });
}

export async function handleA2A(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  const path = url.pathname;
  if (path === "/a2a" || path === "/a2a/") {
    return request.method === "GET" || request.method === "HEAD" ? describeEndpoint() : methodNotAllowed("GET");
  }
  // Both bindings share the base URL: JSON-RPC posts to the base itself, and
  // HTTP+JSON operations are paths under it, such as /a2a/v1/message:send.
  if (path === A2A_BASE_PATH || path === `${A2A_BASE_PATH}/`) {
    if (request.method === "GET" || request.method === "HEAD") return describeEndpoint();
    return handleJsonRpc(request, env, url);
  }
  if (path.startsWith(`${A2A_BASE_PATH}/`)) return handleRest(request, env, url, path.slice(A2A_BASE_PATH.length));
  return errorEnvelope(404, "NOT_FOUND", "Unknown A2A endpoint. See /a2a.");
}
