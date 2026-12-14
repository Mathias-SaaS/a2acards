import { extractInterfaces } from "./a2a-validator.js";
import { safeHttpUrl } from "./listing-trust.js";

const SAMPLE_MESSAGE_ID = "00000000-0000-4000-8000-000000000001";
const SAMPLE_TEXT = "Hello! What can you do?";

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Quote a value for a POSIX shell single-quoted string. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function isV1(version) {
  return /^1(\.|$)/.test(String(version ?? ""));
}

function isLegacy(version) {
  return /^0\./.test(String(version ?? ""));
}

// Header names are restricted to letters, digits and hyphens so that they are
// safe inside double-quoted shell strings and code literals.
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Describe the first credential header a card asks for, using placeholders
 * only. Supports v1.0 proto-shaped schemes and v0.3 OpenAPI-shaped schemes.
 */
export function describeAuthHeader(card) {
  const schemes = isRecord(card?.securitySchemes) ? Object.values(card.securitySchemes) : [];
  let fallback = null;
  for (const raw of schemes) {
    if (!isRecord(raw)) continue;
    const apiKey = isRecord(raw.apiKeySecurityScheme)
      ? { location: raw.apiKeySecurityScheme.location, name: raw.apiKeySecurityScheme.name }
      : raw.type === "apiKey"
        ? { location: raw.in, name: raw.name }
        : null;
    if (apiKey) {
      if (String(apiKey.location).toLowerCase() === "header" && typeof apiKey.name === "string" && HEADER_NAME_RE.test(apiKey.name)) {
        return { name: apiKey.name, value: "$A2A_API_KEY", envVar: "A2A_API_KEY" };
      }
      fallback ??= { name: null };
      continue;
    }
    const http = isRecord(raw.httpAuthSecurityScheme)
      ? raw.httpAuthSecurityScheme.scheme
      : raw.type === "http"
        ? raw.scheme
        : undefined;
    if (typeof http === "string") {
      if (http.toLowerCase() === "bearer") {
        return { name: "Authorization", value: "Bearer $A2A_TOKEN", envVar: "A2A_TOKEN" };
      }
      if (http.toLowerCase() === "basic") {
        return { name: "Authorization", value: "Basic $A2A_BASIC_CREDENTIALS", envVar: "A2A_BASIC_CREDENTIALS" };
      }
      fallback ??= { name: null };
      continue;
    }
    if (
      isRecord(raw.oauth2SecurityScheme) ||
      isRecord(raw.openIdConnectSecurityScheme) ||
      raw.type === "oauth2" ||
      raw.type === "openIdConnect"
    ) {
      return { name: "Authorization", value: "Bearer $A2A_TOKEN", envVar: "A2A_TOKEN" };
    }
    if (raw.type !== "none") fallback ??= { name: null };
  }
  return fallback;
}

function sendMessageRequest(binding, version) {
  if (isLegacy(version)) {
    const message = {
      kind: "message",
      messageId: SAMPLE_MESSAGE_ID,
      role: "user",
      parts: [{ kind: "text", text: SAMPLE_TEXT }],
    };
    return binding === "JSONRPC"
      ? { path: "", body: { jsonrpc: "2.0", id: 1, method: "message/send", params: { message } } }
      : { path: "/v1/message:send", body: { message } };
  }
  const message = {
    messageId: SAMPLE_MESSAGE_ID,
    role: "ROLE_USER",
    parts: [{ text: SAMPLE_TEXT }],
  };
  return binding === "JSONRPC"
    ? { path: "", body: { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message } } }
    : { path: "/message:send", body: { message } };
}

const ID_PLACEHOLDER = "__A2ACARDS_MESSAGE_ID__";

function withIdPlaceholder(body) {
  if (body.params) {
    return { ...body, params: { ...body.params, message: { ...body.params.message, messageId: ID_PLACEHOLDER } } };
  }
  return { ...body, message: { ...body.message, messageId: ID_PLACEHOLDER } };
}

function joinPath(base, suffix) {
  if (!suffix) return base;
  return base.replace(/\/+$/, "") + suffix;
}

// A URL that points at a .json file is a static document, not a service that
// accepts SendMessage, so no request example is generated for it.
function isStaticDocument(value) {
  try {
    return /\.json$/i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

/**
 * Pick the interface that a copy-paste example can call with plain HTTP:
 * prefer A2A v1.0, then JSON-RPC over HTTP+JSON.
 */
export function pickHttpInterface(card) {
  const candidates = extractInterfaces(card).filter(
    (iface) =>
      (iface.protocolBinding === "JSONRPC" || iface.protocolBinding === "HTTP+JSON") &&
      (isV1(iface.protocolVersion) || isLegacy(iface.protocolVersion)) &&
      safeHttpUrl(iface.url) &&
      !isStaticDocument(iface.url),
  );
  const rank = (iface) => (isV1(iface.protocolVersion) ? 0 : 2) + (iface.protocolBinding === "JSONRPC" ? 0 : 1);
  return candidates.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * Build copy-ready examples for an Agent Card listing. Every value from the
 * card is either a validated http(s) URL or a header name matching the RFC
 * token grammar, and shell values are single-quoted.
 */
export function buildConnectSnippets({ card, cardUrl, mcpUrl }) {
  const discoveryUrl = safeHttpUrl(cardUrl);
  const snippets = [];

  if (discoveryUrl) {
    snippets.push({
      id: "discovery",
      label: "Fetch the Agent Card",
      language: "bash",
      code: `curl --silent --show-error --max-time 10 \\\n  -- ${shellQuote(discoveryUrl)}`,
    });
  }

  if (mcpUrl) return { snippets, iface: null, auth: null };

  const iface = pickHttpInterface(card);
  if (!iface) return { snippets, iface: null, auth: describeAuthHeader(card) };

  const auth = describeAuthHeader(card);
  const { path, body } = sendMessageRequest(iface.protocolBinding, iface.protocolVersion);
  const endpoint = joinPath(safeHttpUrl(iface.url), path);
  const v1 = isV1(iface.protocolVersion);
  // The v1.0 HTTP+JSON binding recommends the A2A media type.
  const contentType = v1 && iface.protocolBinding === "HTTP+JSON" ? "application/a2a+json" : "application/json";
  const headers = [["Content-Type", contentType]];
  if (v1) headers.push(["A2A-Version", "1.0"]);
  if (auth?.name) headers.push([auth.name, auth.value]);
  const bodyJson = JSON.stringify(body);
  const method = v1
    ? iface.protocolBinding === "JSONRPC" ? "SendMessage" : "POST /message:send"
    : iface.protocolBinding === "JSONRPC" ? "message/send" : "POST /v1/message:send";

  const curlHeaders = headers
    .map(([name, value]) =>
      value.includes("$") ? `  --header "${name}: ${value}"` : `  --header ${shellQuote(`${name}: ${value}`)}`,
    )
    .join(" \\\n");
  snippets.push({
    id: "curl",
    label: `Send a message (${method})`,
    language: "bash",
    code: `curl --silent --show-error --max-time 30 \\\n${curlHeaders} \\\n  --data ${shellQuote(bodyJson)} \\\n  -- ${shellQuote(endpoint)}`,
  });

  const jsHeaders = headers
    .map(([name, value]) => {
      const env = value.match(/\$(A2A_[A-Z_]+)/)?.[1];
      const jsValue = !env
        ? JSON.stringify(value)
        : value === `$${env}`
          ? `process.env.${env}`
          : `\`${value.replace(`$${env}`, `\${process.env.${env}}`)}\``;
      return `    ${JSON.stringify(name)}: ${jsValue},`;
    })
    .join("\n");
  const jsBody = JSON.stringify(withIdPlaceholder(body), null, 2)
    .replace(`"${ID_PLACEHOLDER}"`, "crypto.randomUUID()")
    .replace(/\n/g, "\n  ");
  snippets.push({
    id: "typescript",
    label: "TypeScript (Node 18+, no SDK)",
    language: "typescript",
    code: `const response = await fetch(${JSON.stringify(endpoint)}, {\n  method: "POST",\n  headers: {\n${jsHeaders}\n  },\n  body: JSON.stringify(${jsBody}),\n});\nconsole.log(await response.json());`,
  });

  const pyHeaders = headers
    .map(([name, value]) => {
      const env = value.match(/\$(A2A_[A-Z_]+)/)?.[1];
      const pyValue = !env
        ? JSON.stringify(value)
        : value === `$${env}`
          ? `os.environ["${env}"]`
          : `f"${value.replace(`$${env}`, `{os.environ['${env}']}`)}"`;
      return `        ${JSON.stringify(name)}: ${pyValue},`;
    })
    .join("\n");
  const pyBody = JSON.stringify(withIdPlaceholder(body), null, 4)
    .replace(`"${ID_PLACEHOLDER}"`, "str(uuid.uuid4())")
    .replace(/\n/g, "\n    ");
  snippets.push({
    id: "python",
    label: "Python (requests, no SDK)",
    language: "python",
    code: `import ${auth?.name ? "os, " : ""}uuid\nimport requests\n\nresponse = requests.post(\n    ${JSON.stringify(endpoint)},\n    headers={\n${pyHeaders}\n    },\n    json=${pyBody},\n    timeout=30,\n)\nprint(response.json())`,
  });

  return { snippets, iface, auth };
}
