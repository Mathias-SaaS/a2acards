import { safeHttpUrl } from "./listing-trust.js";

const SAMPLE_TEXT = "Hello! What can you do?";
const ID_PLACEHOLDER = "__A2ACARDS_MESSAGE_ID__";
const ID_FIELD_RE = new RegExp(`("messageId":\\s*)"${ID_PLACEHOLDER}"`);

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Quote a value for a POSIX shell single-quoted string. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

const V1_VERSION_RE = /^1\.0(\.\d+)?$/;
const LEGACY_VERSION_RE = /^0\.3(\.\d+)?$/;
const SUPPORTED_BINDINGS = new Set(["JSONRPC", "HTTP+JSON"]);

function versionFamily(version) {
  if (V1_VERSION_RE.test(version)) return "1.0";
  if (LEGACY_VERSION_RE.test(version)) return "0.3";
  return null;
}

// A URL that points at a .json file is a static document, not a service that
// accepts SendMessage, so no request example is generated for it.
function isStaticDocument(url) {
  return /\.json$/i.test(url.pathname);
}

/**
 * Interfaces exactly as the card declares them, in the card's order. Unlike
 * extractInterfaces, no defaults are filled in: a missing binding or version
 * means the interface can't be turned into a request example.
 */
export function declaredInterfaces(card) {
  if (!isRecord(card)) return [];
  if (Array.isArray(card.supportedInterfaces) && card.supportedInterfaces.length > 0) {
    return card.supportedInterfaces.filter(isRecord).map((iface) => ({
      url: nonEmptyString(iface.url),
      protocolBinding: nonEmptyString(iface.protocolBinding),
      protocolVersion: nonEmptyString(iface.protocolVersion),
      tenant: nonEmptyString(iface.tenant),
    }));
  }
  const cardVersion = nonEmptyString(card.protocolVersion);
  const legacy = [];
  if (nonEmptyString(card.url)) {
    legacy.push({
      url: nonEmptyString(card.url),
      protocolBinding: nonEmptyString(card.preferredTransport),
      protocolVersion: cardVersion,
      tenant: null,
    });
  }
  if (Array.isArray(card.additionalInterfaces)) {
    for (const iface of card.additionalInterfaces.filter(isRecord)) {
      legacy.push({
        url: nonEmptyString(iface.url),
        protocolBinding: nonEmptyString(iface.transport) ?? nonEmptyString(iface.protocolBinding),
        protocolVersion: nonEmptyString(iface.protocolVersion) ?? cardVersion,
        tenant: null,
      });
    }
  }
  return legacy;
}

/**
 * The first declared interface that the generator implements: JSON-RPC or
 * HTTP+JSON, A2A 1.0 or 0.3, an http(s) service URL, and no tenant on
 * HTTP+JSON (the tenant's path mapping there isn't generated).
 */
export function pickHttpInterface(card) {
  for (const iface of declaredInterfaces(card)) {
    if (!iface.url || !iface.protocolBinding || !iface.protocolVersion) continue;
    if (!SUPPORTED_BINDINGS.has(iface.protocolBinding)) continue;
    const family = versionFamily(iface.protocolVersion);
    if (!family) continue;
    const href = safeHttpUrl(iface.url);
    if (!href) continue;
    if (isStaticDocument(new URL(href))) continue;
    if (iface.tenant && (iface.protocolBinding !== "JSONRPC" || family !== "1.0")) continue;
    return { ...iface, url: href, family };
  }
  return null;
}

// Header names are restricted to letters, digits and hyphens so that they are
// safe inside double-quoted shell strings and code literals.
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/;

/** The header one security scheme definition asks for, or null if unsupported. */
function schemeHeader(raw) {
  if (!isRecord(raw)) return null;
  const apiKey = isRecord(raw.apiKeySecurityScheme)
    ? { location: raw.apiKeySecurityScheme.location, name: raw.apiKeySecurityScheme.name }
    : raw.type === "apiKey"
      ? { location: raw.in, name: raw.name }
      : null;
  if (apiKey) {
    return typeof apiKey.location === "string" && apiKey.location.toLowerCase() === "header" &&
      typeof apiKey.name === "string" &&
      HEADER_NAME_RE.test(apiKey.name)
      ? { name: apiKey.name, prefix: "", envVar: "A2A_API_KEY" }
      : null;
  }
  const http = isRecord(raw.httpAuthSecurityScheme)
    ? raw.httpAuthSecurityScheme.scheme
    : raw.type === "http"
      ? raw.scheme
      : undefined;
  if (typeof http === "string") {
    if (http.toLowerCase() === "bearer") return { name: "Authorization", prefix: "Bearer ", envVar: "A2A_TOKEN" };
    if (http.toLowerCase() === "basic") {
      return { name: "Authorization", prefix: "Basic ", envVar: "A2A_BASIC_CREDENTIALS" };
    }
    return null;
  }
  if (
    isRecord(raw.oauth2SecurityScheme) ||
    isRecord(raw.openIdConnectSecurityScheme) ||
    raw.type === "oauth2" ||
    raw.type === "openIdConnect"
  ) {
    return { name: "Authorization", prefix: "Bearer ", envVar: "A2A_TOKEN" };
  }
  return null;
}

/** Scheme names of one requirement, for v1.0 `{ schemes: {...} }` and legacy `{ name: [] }` shapes. */
function requirementSchemeNames(requirement) {
  if (!isRecord(requirement)) return null;
  const schemes = isRecord(requirement.schemes) ? requirement.schemes : requirement;
  return Object.keys(schemes);
}

/**
 * Resolve the card's security requirements. The requirement list holds
 * alternatives, and one alternative may need several schemes at once. The
 * securitySchemes definitions are only used to look names up.
 *
 * - `none`: no credentials needed (no requirements, or an empty alternative)
 * - `headers`: the first alternative whose every scheme maps to a header
 * - `unsupported`: credentials are required but no alternative can be generated
 * - `unspecified`: schemes are defined but the card lists no requirement
 */
export function resolveAuth(card) {
  const definitions = isRecord(card?.securitySchemes) ? card.securitySchemes : {};
  const requirements =
    Array.isArray(card?.securityRequirements) && card.securityRequirements.length > 0
      ? card.securityRequirements
      : Array.isArray(card?.security) && card.security.length > 0
        ? card.security
        : [];
  if (requirements.length === 0) {
    return { status: Object.keys(definitions).length > 0 ? "unspecified" : "none", headers: [] };
  }
  for (const requirement of requirements) {
    const names = requirementSchemeNames(requirement);
    if (!names) continue;
    if (names.length === 0) return { status: "none", headers: [] };
    const headers = [];
    const seen = new Set();
    let complete = true;
    for (const name of names) {
      const header = Object.hasOwn(definitions, name) ? schemeHeader(definitions[name]) : null;
      if (!header || seen.has(header.name.toLowerCase())) {
        complete = false;
        break;
      }
      seen.add(header.name.toLowerCase());
      headers.push(header);
    }
    if (!complete) continue;
    const envCounts = new Map();
    return {
      status: "headers",
      headers: headers.map((header) => {
        const count = (envCounts.get(header.envVar) ?? 0) + 1;
        envCounts.set(header.envVar, count);
        const envVar = count === 1 ? header.envVar : `${header.envVar}_${count}`;
        return { name: header.name, value: `${header.prefix}$${envVar}`, envVar };
      }),
    };
  }
  return { status: "unsupported", headers: [] };
}

function sendMessageRequest(iface) {
  if (iface.family === "0.3") {
    const message = {
      kind: "message",
      messageId: ID_PLACEHOLDER,
      role: "user",
      parts: [{ kind: "text", text: SAMPLE_TEXT }],
    };
    return iface.protocolBinding === "JSONRPC"
      ? { path: "", body: { jsonrpc: "2.0", id: 1, method: "message/send", params: { message } } }
      : { path: "/v1/message:send", body: { message } };
  }
  const message = { messageId: ID_PLACEHOLDER, role: "ROLE_USER", parts: [{ text: SAMPLE_TEXT }] };
  return iface.protocolBinding === "JSONRPC"
    ? {
        path: "",
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "SendMessage",
          params: { ...(iface.tenant ? { tenant: iface.tenant } : {}), message },
        },
      }
    : { path: "/message:send", body: { message } };
}

/** Append an operation path to the URL's pathname, keeping the query and dropping the fragment. */
export function endpointUrl(base, suffix) {
  const url = new URL(base);
  if (suffix) url.pathname = url.pathname.replace(/\/+$/, "") + suffix;
  url.hash = "";
  return url.href;
}

function envName(value) {
  return value.match(/\$(A2A_[A-Z0-9_]+)/)?.[1] ?? null;
}

/**
 * Build copy-ready examples for an Agent Card listing. Every value from the
 * card is a validated http(s) URL, a header name matching HEADER_NAME_RE or
 * a JSON string value, and shell values are single-quoted. Credentials are
 * only environment-variable placeholders, are only sent to https endpoints,
 * and none of the examples follow redirects.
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

  if (mcpUrl) return { snippets, iface: null, auth: null, reason: "mcp" };

  const iface = pickHttpInterface(card);
  if (!iface) return { snippets, iface: null, auth: null, reason: "no_interface" };

  const auth = resolveAuth(card);
  if (auth.status === "unsupported") return { snippets, iface, auth, reason: "auth_unsupported" };
  if (auth.status === "headers" && new URL(iface.url).protocol !== "https:") {
    return { snippets, iface, auth, reason: "credentials_need_https" };
  }

  const { path, body } = sendMessageRequest(iface);
  const endpoint = endpointUrl(iface.url, path);
  const v1 = iface.family === "1.0";
  // The v1.0 HTTP+JSON binding recommends the A2A media type.
  const contentType = v1 && iface.protocolBinding === "HTTP+JSON" ? "application/a2a+json" : "application/json";
  const headers = [["Content-Type", contentType]];
  if (v1) headers.push(["A2A-Version", "1.0"]);
  for (const header of auth.headers) headers.push([header.name, header.value]);
  const method = v1
    ? iface.protocolBinding === "JSONRPC" ? "SendMessage" : "POST /message:send"
    : iface.protocolBinding === "JSONRPC" ? "message/send" : "POST /v1/message:send";

  // cURL: a fresh message ID per run, spliced into the single-quoted body.
  // curl doesn't follow redirects unless --location is given.
  const curlHeaders = headers
    .map(([name, value]) =>
      envName(value) ? `  --header "${name}: ${value}"` : `  --header ${shellQuote(`${name}: ${value}`)}`,
    )
    .join(" \\\n");
  const curlBody = shellQuote(JSON.stringify(body)).replace(ID_FIELD_RE, `$1"'"$MESSAGE_ID"'"`);
  snippets.push({
    id: "curl",
    label: `Send a message (${method})`,
    language: "bash",
    code: `MESSAGE_ID="$(uuidgen)"\ncurl --silent --show-error --max-time 30 \\\n${curlHeaders} \\\n  --data ${curlBody} \\\n  -- ${shellQuote(endpoint)}`,
  });

  const jsHeaders = headers
    .map(([name, value]) => {
      const env = envName(value);
      const jsValue = !env
        ? JSON.stringify(value)
        : value === `$${env}`
          ? `process.env.${env}`
          : `\`${value.replace(`$${env}`, `\${process.env.${env}}`)}\``;
      return `    ${JSON.stringify(name)}: ${jsValue},`;
    })
    .join("\n");
  const jsBody = JSON.stringify(body, null, 2).replace(ID_FIELD_RE, "$1randomUUID()").replace(/\n/g, "\n  ");
  snippets.push({
    id: "typescript",
    label: "TypeScript (Node 18+, no SDK)",
    language: "typescript",
    code: `import { randomUUID } from "node:crypto";\n\nconst response = await fetch(${JSON.stringify(endpoint)}, {\n  method: "POST",\n  redirect: "error",\n  headers: {\n${jsHeaders}\n  },\n  body: JSON.stringify(${jsBody}),\n});\nconsole.log(await response.json());`,
  });

  const pyHeaders = headers
    .map(([name, value]) => {
      const env = envName(value);
      const pyValue = !env
        ? JSON.stringify(value)
        : value === `$${env}`
          ? `os.environ["${env}"]`
          : `f"${value.replace(`$${env}`, `{os.environ['${env}']}`)}"`;
      return `        ${JSON.stringify(name)}: ${pyValue},`;
    })
    .join("\n");
  const pyBody = JSON.stringify(body, null, 4).replace(ID_FIELD_RE, "$1str(uuid.uuid4())").replace(/\n/g, "\n    ");
  snippets.push({
    id: "python",
    label: "Python (requests, no SDK)",
    language: "python",
    code: `import ${auth.headers.length ? "os, " : ""}uuid\nimport requests\n\nresponse = requests.post(\n    ${JSON.stringify(endpoint)},\n    headers={\n${pyHeaders}\n    },\n    json=${pyBody},\n    allow_redirects=False,\n    timeout=30,\n)\nprint(response.json())`,
  });

  return { snippets, iface, auth, reason: null };
}

/** Plain-text notice to show next to the examples and their copy buttons. */
export function connectNotice({ iface, auth, reason }) {
  switch (reason) {
    case "mcp":
      return "MCP-only listing. Use an MCP client with the endpoint above.";
    case "no_interface":
      return "The card declares no complete JSON-RPC or HTTP+JSON interface for A2A 1.0 or 0.3 that these examples support, so only the discovery request is shown.";
    case "auth_unsupported":
      return "The card requires authentication that these examples can't set up, so only the discovery request is shown. Configure the credentials its security requirements name.";
    case "credentials_need_https":
      return "The card requires credentials but its endpoint is not HTTPS, so no request example is shown.";
    default: {
      const parts = [
        `Generated from the card for its ${iface.protocolBinding} interface (A2A ${iface.protocolVersion}). The endpoint and its owner are not verified, and these examples have not been run against it.`,
      ];
      if (auth?.status === "headers") {
        parts.push(`Set ${auth.headers.map((h) => h.envVar).join(" and ")} to credentials issued by the publisher.`);
      } else if (auth?.status === "unspecified") {
        parts.push("The card defines authentication schemes but lists no requirement, so you may need to add credentials.");
      }
      return parts.join(" ");
    }
  }
}
