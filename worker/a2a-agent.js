// The a2acards.com A2A agent: the protocol-independent part.
//
// It answers one A2A v1.0 SendMessage request with one Message. The agent is
// stateless: it never creates tasks, so task methods answer TaskNotFound.
// Registry data comes from the static files the build already publishes
// (/registry/summary.json and /registry/cards/{slug}.json), loaded through the
// `loadJson` function the caller passes in.

import { REGISTRY_CATEGORIES, validateAgentCard } from "../src/lib/a2a-validator.js";

export const SITE_ORIGIN = "https://a2acards.com";
export const SUPPORTED_VERSION = "1.0";

export const SKILL_IDS = ["discover-agent-cards", "get-agent-card", "validate-agent-card", "registry-stats"];

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BINDINGS = { JSONRPC: "JSONRPC", "JSON-RPC": "JSONRPC", "HTTP+JSON": "HTTP+JSON", REST: "HTTP+JSON", GRPC: "GRPC" };
const STOP_WORDS = new Set(
  "a an and any are can card cards category do does find for from get give has have i in is it list look me of on or pass passes please search show skill skills some support supports supporting that the to validation which with agent agents a2a".split(" "),
);

/**
 * An A2A protocol error. `code` is the JSON-RPC code, `status` the HTTP status
 * and `grpcStatus` the canonical status name. Errors the A2A spec defines carry
 * a `reason` for their google.rpc.ErrorInfo detail; `metadata` adds context
 * such as the task id.
 */
export class A2AError extends Error {
  constructor(kind, message, metadata = undefined) {
    super(message);
    this.kind = kind;
    const spec = ERRORS[kind];
    this.code = spec.code;
    this.status = spec.status;
    this.grpcStatus = spec.grpcStatus;
    this.reason = spec.reason;
    this.metadata = metadata;
  }

  /** The google.rpc.ErrorInfo details for this error, or [] for plain JSON-RPC errors. */
  details() {
    if (!this.reason) return [];
    const metadata = {};
    for (const [key, value] of Object.entries(this.metadata || {})) {
      if (value !== undefined && value !== null) metadata[key] = String(value);
    }
    metadata.timestamp = new Date().toISOString();
    return [{ "@type": ERROR_INFO_TYPE, reason: this.reason, domain: A2A_ERROR_DOMAIN, metadata }];
  }
}

export const ERROR_INFO_TYPE = "type.googleapis.com/google.rpc.ErrorInfo";
export const A2A_ERROR_DOMAIN = "a2a-protocol.org";

// HTTP and gRPC status names follow the A2A 1.0 error mapping (section 5.4).
export const ERRORS = {
  parse: { code: -32700, status: 400, grpcStatus: "INVALID_ARGUMENT" },
  invalidRequest: { code: -32600, status: 400, grpcStatus: "INVALID_ARGUMENT" },
  methodNotFound: { code: -32601, status: 404, grpcStatus: "NOT_FOUND" },
  invalidParams: { code: -32602, status: 400, grpcStatus: "INVALID_ARGUMENT" },
  internal: { code: -32603, status: 500, grpcStatus: "INTERNAL" },
  taskNotFound: { code: -32001, status: 404, grpcStatus: "NOT_FOUND", reason: "TASK_NOT_FOUND" },
  pushNotSupported: {
    code: -32003,
    status: 400,
    grpcStatus: "FAILED_PRECONDITION",
    reason: "PUSH_NOTIFICATION_NOT_SUPPORTED",
  },
  unsupportedOperation: { code: -32004, status: 400, grpcStatus: "FAILED_PRECONDITION", reason: "UNSUPPORTED_OPERATION" },
  contentTypeNotSupported: {
    code: -32005,
    status: 400,
    grpcStatus: "INVALID_ARGUMENT",
    reason: "CONTENT_TYPE_NOT_SUPPORTED",
  },
  extendedCardNotConfigured: {
    code: -32007,
    status: 400,
    grpcStatus: "FAILED_PRECONDITION",
    reason: "EXTENDED_AGENT_CARD_NOT_CONFIGURED",
  },
  versionNotSupported: { code: -32009, status: 400, grpcStatus: "FAILED_PRECONDITION", reason: "VERSION_NOT_SUPPORTED" },
};

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks the requested protocol version (the A2A-Version header or query
 * parameter). A missing or empty value is answered with 1.0 semantics, since
 * this agent implements no other version; any other Major.Minor is refused.
 */
export function checkVersion(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") return;
  const match = /^(\d+)\.(\d+)(?:\.\d+)?$/.exec(value);
  if (!match || `${Number(match[1])}.${Number(match[2])}` !== SUPPORTED_VERSION) {
    throw new A2AError(
      "versionNotSupported",
      `A2A version ${value.slice(0, 20)} is not supported. This agent implements A2A ${SUPPORTED_VERSION}.`,
      { requestedVersion: value.slice(0, 20), supportedVersions: SUPPORTED_VERSION },
    );
  }
}

/** Reads the output modes the client accepts; throws when it accepts neither text nor JSON. */
export function outputModes(configuration) {
  const accepted = isRecord(configuration) && Array.isArray(configuration.acceptedOutputModes)
    ? configuration.acceptedOutputModes.filter((mode) => typeof mode === "string").map((mode) => mode.toLowerCase().trim())
    : [];
  if (accepted.length === 0) return { text: true, data: true };
  const allows = (type) =>
    accepted.some((mode) => mode === type || mode === "*/*" || mode === `${type.split("/")[0]}/*`);
  const modes = { text: allows("text/plain"), data: allows("application/json") };
  if (!modes.text && !modes.data) {
    throw new A2AError(
      "contentTypeNotSupported",
      "This agent answers with text/plain and application/json parts only.",
    );
  }
  return modes;
}

/** Validates a SendMessageRequest and returns the message and the configuration. */
export function readSendMessageRequest(params) {
  if (!isRecord(params)) throw new A2AError("invalidParams", "Params must be a SendMessageRequest object.");
  const { message } = params;
  if (!isRecord(message)) throw new A2AError("invalidParams", "`message` is required.");
  if (typeof message.messageId !== "string" || message.messageId.trim() === "") {
    throw new A2AError("invalidParams", "`message.messageId` is required.");
  }
  if (message.role !== "ROLE_USER" && message.role !== 1) {
    throw new A2AError("invalidParams", "`message.role` must be ROLE_USER.");
  }
  if (!Array.isArray(message.parts) || message.parts.length === 0) {
    throw new A2AError("invalidParams", "`message.parts` must contain at least one part.");
  }
  if (typeof message.taskId === "string" && message.taskId !== "") {
    throw new A2AError("taskNotFound", "This agent keeps no tasks, so it can't continue task " + message.taskId.slice(0, 80) + ".", {
      taskId: message.taskId.slice(0, 200),
    });
  }
  if (message.contextId !== undefined && typeof message.contextId !== "string") {
    throw new A2AError("invalidParams", "`message.contextId` must be a string.");
  }
  return { message, configuration: params.configuration };
}

/** Splits the message parts into the text and the first structured (JSON object) input. */
export function readParts(parts) {
  const texts = [];
  let data = null;
  for (const part of parts) {
    if (!isRecord(part)) throw new A2AError("invalidParams", "Each part must be an object.");
    if (typeof part.text === "string") {
      const mediaType = typeof part.mediaType === "string" ? part.mediaType.toLowerCase() : "";
      if (mediaType === "application/json") {
        data ??= parseJsonObject(part.text);
      } else {
        texts.push(part.text);
      }
    } else if ("data" in part) {
      if (!isRecord(part.data)) throw new A2AError("invalidParams", "A data part must hold a JSON object.");
      data ??= part.data;
    } else if ("url" in part || "raw" in part) {
      throw new A2AError(
        "contentTypeNotSupported",
        "This agent reads text and JSON data parts only. Send the Agent Card JSON itself, not a file or a URL.",
      );
    } else {
      throw new A2AError("invalidParams", "Each part needs `text` or `data`.");
    }
  }
  const text = texts.join("\n").trim();
  if (!data && text.startsWith("{")) {
    try {
      data = parseJsonObject(text);
      return { text: "", data };
    } catch {
      // Not JSON after all: treat it as a text query.
    }
  }
  return { text, data };
}

function parseJsonObject(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new A2AError("invalidParams", "A part marked application/json does not hold valid JSON.");
  }
  if (!isRecord(value)) throw new A2AError("invalidParams", "JSON input must be an object.");
  return value;
}

function looksLikeAgentCard(value) {
  return isRecord(value) && typeof value.name === "string" &&
    ("supportedInterfaces" in value || "skills" in value || "capabilities" in value || "url" in value);
}

/** Decides which skill a request is for and with which arguments. */
export function routeRequest({ text, data }) {
  if (data) {
    const skill = typeof data.skill === "string" ? data.skill.trim() : "";
    if (skill && !SKILL_IDS.includes(skill)) {
      throw new A2AError("invalidParams", `Unknown skill "${skill.slice(0, 60)}". Skills: ${SKILL_IDS.join(", ")}.`);
    }
    if (skill === "validate-agent-card" || (!skill && (isRecord(data.card) || looksLikeAgentCard(data)))) {
      return { skill: "validate-agent-card", args: { card: isRecord(data.card) ? data.card : data } };
    }
    if (skill === "get-agent-card" || (!skill && (typeof data.slug === "string" || typeof data.cardUrl === "string"))) {
      return { skill: "get-agent-card", args: { slug: data.slug, cardUrl: data.cardUrl } };
    }
    if (skill === "registry-stats") return { skill: "registry-stats", args: {} };
    return { skill: "discover-agent-cards", args: readSearchArgs(data) };
  }

  if (text === "") throw new A2AError("invalidParams", "Send a text part with a search, or a data part.");
  if (/^(registry\s+)?(stats|statistics)\b|^how many\b/i.test(text)) return { skill: "registry-stats", args: {} };
  const urls = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  if (urls.length === 1) return { skill: "get-agent-card", args: { cardUrl: urls[0].replace(/[.,;!?)]+$/, "") } };
  const get = /^(?:get|show|fetch|card)\b.*?\s(\S+)$/i.exec(text);
  if (get && (/^(?:get|show|fetch|card)\s+\S+$/i.test(text) || /-/.test(get[1]))) {
    return { skill: "get-agent-card", args: refArgs(get[1].replace(/[.,;!?]+$/, "")) };
  }
  if (/^\S+$/.test(text) && (/^https?:\/\//i.test(text) || (text.includes("-") && SLUG_RE.test(text)))) {
    return { skill: "get-agent-card", args: refArgs(text), fallbackToSearch: !/^https?:\/\//i.test(text) };
  }
  return { skill: "discover-agent-cards", args: parseSearchText(text) };
}

function refArgs(value) {
  return /^https?:\/\//i.test(value) ? { cardUrl: value } : { slug: value.toLowerCase() };
}

function toBool(value) {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "yes" || value === "1") return true;
  if (value === "false" || value === "no" || value === "0") return false;
  return undefined;
}

function toInt(value) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return Number.isInteger(number) ? number : undefined;
}

/** Normalizes structured search arguments, ignoring unknown keys. */
export function readSearchArgs(input) {
  const args = {};
  if (typeof input.query === "string" && input.query.trim()) args.terms = terms(input.query);
  if (typeof input.category === "string" && input.category.trim()) args.category = matchCategory(input.category);
  if (typeof input.binding === "string" && input.binding.trim()) args.binding = matchBinding(input.binding);
  const tags = typeof input.tag === "string" ? [input.tag] : Array.isArray(input.tags) ? input.tags : [];
  const cleanTags = tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim().toLowerCase());
  if (cleanTags.length) args.tags = cleanTags.slice(0, 10);
  for (const key of ["v1Valid", "reachable", "streaming"]) {
    const value = toBool(input[key]);
    if (value !== undefined) args[key] = value;
  }
  const limit = toInt(input.limit);
  if (limit !== undefined) args.limit = limit;
  const offset = toInt(input.offset);
  if (offset !== undefined) args.offset = offset;
  return args;
}

/**
 * Parses a text search such as `weather binding:jsonrpc v1 reachable`.
 * `key:value` tokens set filters; the words v1, v1.0, reachable, online,
 * streaming and binding names set filters; the other words are search terms.
 */
export function parseSearchText(text) {
  const raw = {};
  const words = [];
  let rest = text;
  // A category named in plain words, such as "Data & Research" or "data and research".
  for (const category of REGISTRY_CATEGORIES) {
    const pattern = new RegExp(
      `\\b${category.toLowerCase().split(/\s*&\s*/).join("\\s*(?:&|and)\\s*")}\\b`,
      "i",
    );
    if (pattern.test(rest)) {
      raw.category = category;
      rest = rest.replace(pattern, " ");
      break;
    }
  }
  // "tagged translation" or "tagged with translation" filters by skill tag.
  rest = rest.replace(/\btagged\s+(?:with\s+)?([^\s,.;!?]+)/gi, (_, tag) => {
    (raw.tags ??= []).push(tag);
    return " ";
  });
  for (const token of rest.match(/\S+:"[^"]*"|\S+/g) || []) {
    const pair = /^([a-zA-Z0-9]+):(.+)$/.exec(token);
    if (pair && !/^https?$/i.test(pair[1])) {
      const key = pair[1].toLowerCase();
      const value = pair[2].replace(/^"|"$/g, "");
      if (key === "category") raw.category = value.replace(/-/g, " ");
      else if (key === "binding" || key === "transport") raw.binding = value;
      else if (key === "tag") (raw.tags ??= []).push(value);
      else if (key === "v1" || key === "v1valid") raw.v1Valid = value;
      else if (key === "reachable" || key === "online") raw.reachable = value;
      else if (key === "streaming") raw.streaming = value;
      else if (key === "limit") raw.limit = value;
      else if (key === "offset") raw.offset = value;
      else words.push(value);
      continue;
    }
    const word = token.toLowerCase().replace(/[.,;!?]+$/, "");
    if (word === "v1" || word === "v1.0" || word === "valid") raw.v1Valid = true;
    else if (word === "reachable" || word === "online") raw.reachable = true;
    else if (word === "streaming") raw.streaming = true;
    else if (BINDINGS[word.toUpperCase()]) raw.binding = word;
    else words.push(word);
  }
  const args = readSearchArgs(raw);
  const remaining = terms(words.join(" "));
  if (remaining.length) args.terms = remaining;
  return args;
}

function terms(text) {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}+#.-]+/u)
        .map((word) => word.replace(/^[.-]+|[.-]+$/g, ""))
        .filter((word) => word.length > 1 && !STOP_WORDS.has(word)),
    ),
  ).slice(0, 12);
}

function squash(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function matchCategory(value) {
  const wanted = squash(value);
  const exact = REGISTRY_CATEGORIES.find((category) => squash(category) === wanted);
  if (exact) return exact;
  const partial = REGISTRY_CATEGORIES.filter((category) => wanted && squash(category).includes(wanted));
  if (partial.length === 1) return partial[0];
  throw new A2AError(
    "invalidParams",
    `Unknown category "${value.slice(0, 60)}". Categories: ${REGISTRY_CATEGORIES.join(", ")}.`,
  );
}

function matchBinding(value) {
  const binding = BINDINGS[value.trim().toUpperCase()];
  if (!binding) throw new A2AError("invalidParams", `Unknown binding "${value.slice(0, 40)}". Use JSONRPC, HTTP+JSON or GRPC.`);
  return binding;
}

/**
 * The result of the last discovery check, from `trust.discovery.status`:
 * "reachable", "unreachable" or "not_checked". Curated listings carry a
 * synthetic `health` record but were never crawled, so health is not used.
 */
function discoveryStatus(entry) {
  const status = entry.trust?.discovery?.status;
  return status === "reachable" || status === "unreachable" ? status : "not_checked";
}

/** true or false from a discovery check, null when the card was not checked. */
function reachableFlag(entry) {
  const status = discoveryStatus(entry);
  return status === "not_checked" ? null : status === "reachable";
}

const DISCOVERY_RANK = { reachable: 2, not_checked: 1, unreachable: 0 };

function cardPageUrl(slug) {
  return `${SITE_ORIGIN}/cards/${encodeURIComponent(slug)}/`;
}

function scoreEntry(entry, searchTerms) {
  if (!searchTerms?.length) return 1;
  const fields = [
    [String(entry.name || "").toLowerCase(), 5],
    [String(entry.slug || ""), 4],
    [(entry.tags || []).join(" ").toLowerCase(), 3],
    [String(entry.organization || "").toLowerCase(), 2],
    [String(entry.category || "").toLowerCase(), 2],
    [String(entry.description || "").toLowerCase(), 1],
  ];
  let score = 0;
  for (const term of searchTerms) {
    let best = 0;
    for (const [field, weight] of fields) {
      if (field.includes(term)) best = Math.max(best, weight);
    }
    if (best === 0) return 0;
    score += best;
  }
  return score;
}

function summarize(entry) {
  return {
    slug: entry.slug,
    name: entry.name,
    description: entry.description,
    organization: entry.organization,
    category: entry.category,
    bindings: entry.bindings || [],
    tags: entry.tags || [],
    specVersion: entry.specVersion,
    v1Valid: Boolean(entry.v1Valid),
    reachable: reachableFlag(entry),
    discovery: discoveryStatus(entry),
    streaming: Boolean(entry.streaming),
    cardUrl: entry.cardUrl,
    pageUrl: cardPageUrl(entry.slug),
    registryUrl: `${SITE_ORIGIN}/registry/cards/${encodeURIComponent(entry.slug)}.json`,
  };
}

/** Searches the summary index. Every search term must match some field. */
export function searchCards(summary, args) {
  const limit = Math.min(Math.max(args.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(args.offset ?? 0, 0);
  const matches = [];
  for (const entry of summary.entries || []) {
    if (args.category && entry.category !== args.category) continue;
    if (args.binding && !(entry.bindings || []).includes(args.binding)) continue;
    if (args.v1Valid !== undefined && Boolean(entry.v1Valid) !== args.v1Valid) continue;
    if (args.reachable !== undefined && discoveryStatus(entry) !== (args.reachable ? "reachable" : "unreachable")) continue;
    if (args.streaming !== undefined && Boolean(entry.streaming) !== args.streaming) continue;
    if (args.tags && !args.tags.every((tag) => (entry.tags || []).some((own) => own.toLowerCase() === tag))) continue;
    const score = scoreEntry(entry, args.terms);
    if (score > 0) matches.push({ entry, score });
  }
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      Number(Boolean(b.entry.v1Valid)) - Number(Boolean(a.entry.v1Valid)) ||
      DISCOVERY_RANK[discoveryStatus(b.entry)] - DISCOVERY_RANK[discoveryStatus(a.entry)] ||
      String(a.entry.name).localeCompare(String(b.entry.name)),
  );
  const page = matches.slice(offset, offset + limit).map(({ entry }) => summarize(entry));
  const filters = {};
  for (const key of ["terms", "category", "binding", "tags", "v1Valid", "reachable", "streaming"]) {
    if (args[key] !== undefined) filters[key] = args[key];
  }
  return {
    skill: "discover-agent-cards",
    filters,
    total: matches.length,
    offset,
    limit,
    ...(offset + limit < matches.length ? { nextOffset: offset + limit } : {}),
    results: page,
  };
}

function canonicalCardUrl(raw) {
  try {
    const url = new URL(raw);
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Resolves a slug, a directory page URL or a discovery URL to a slug in the index. */
export function resolveSlug(summary, { slug, cardUrl }) {
  const entries = summary.entries || [];
  if (typeof slug === "string" && slug.trim()) {
    const wanted = slug.trim().toLowerCase();
    return entries.some((entry) => entry.slug === wanted) ? wanted : null;
  }
  if (typeof cardUrl !== "string") return null;
  const canonical = canonicalCardUrl(cardUrl.trim());
  if (!canonical) return null;
  const page = /^a2acards\.com\/(?:cards|registry\/cards)\/([a-z0-9-]+?)(?:\.json|\.md)?$/.exec(canonical);
  if (page && entries.some((entry) => entry.slug === page[1])) return page[1];
  return entries.find((entry) => canonicalCardUrl(entry.cardUrl) === canonical)?.slug ?? null;
}

function describeCard(entry) {
  return {
    skill: "get-agent-card",
    found: true,
    slug: entry.slug,
    category: entry.category,
    source: entry.source,
    cardUrl: entry.cardUrl,
    pageUrl: cardPageUrl(entry.slug),
    specVersion: entry.specVersion,
    v1Valid: Boolean(entry.v1Valid),
    errorCount: entry.errorCount ?? 0,
    warningCount: entry.warningCount ?? 0,
    reachable: reachableFlag(entry),
    discovery: discoveryStatus(entry),
    ...(entry.health ? { health: entry.health } : {}),
    ...(entry.trust ? { trust: entry.trust } : {}),
    card: entry.card,
  };
}

export function validateCard(card) {
  const result = validateAgentCard(card);
  const issue = (item) => ({
    rule: item.rule,
    path: item.path,
    message: item.message,
    ...(item.hint ? { hint: item.hint } : {}),
    ruleUrl: `${SITE_ORIGIN}/validator/rules/${encodeURIComponent(item.rule)}/`,
  });
  return {
    skill: "validate-agent-card",
    valid: result.valid,
    detectedVersion: result.detectedVersion,
    errors: result.errors.map(issue),
    warnings: result.warnings.map(issue),
  };
}

function statsResult(summary) {
  const stats = summary.stats || {};
  return {
    skill: "registry-stats",
    generatedAt: summary.generatedAt,
    total: stats.total ?? (summary.entries || []).length,
    reachable: stats.discovery?.reachable,
    unreachable: stats.discovery?.unreachable,
    discoveryChecked: stats.discovery?.sampleSize,
    ...(stats.discovery?.lastCheckedAt ? { discoveryCheckedAt: stats.discovery.lastCheckedAt } : {}),
    v1Valid: stats.v1Compliant,
    legacyV03: stats.legacyV03,
    streaming: stats.streamingCount,
    signed: stats.signedCount,
    byBinding: stats.byBinding || {},
    byCategory: stats.byCategory || {},
    ...(stats.lastCrawledAt ? { lastCrawledAt: stats.lastCrawledAt } : {}),
    statsUrl: `${SITE_ORIGIN}/stats/`,
  };
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function discoveryLabel(status) {
  if (status === "reachable") return "reachable at the last check";
  if (status === "unreachable") return "unreachable at the last check";
  return "reachability not checked";
}

/** A short plain-text summary of a skill result, for clients that read text only. */
export function resultText(result) {
  switch (result.skill) {
    case "discover-agent-cards": {
      if (result.total === 0) return "No Agent Cards in the a2acards.com directory match this search.";
      const shown = result.results
        .map((item, index) => {
          const flags = [
            item.v1Valid ? "A2A v1.0 valid" : `schema ${item.specVersion || "not v1.0"}`,
            discoveryLabel(item.discovery),
            item.bindings.length ? item.bindings.join(", ") : null,
          ].filter(Boolean).join("; ");
          return `${result.offset + index + 1}. ${item.name} (${item.slug}): ${flags}. ${item.pageUrl}`;
        })
        .join("\n");
      const more = result.nextOffset !== undefined ? `\nAdd offset:${result.nextOffset} to the search (or "offset": ${result.nextOffset} in a data part) for more.` : "";
      return `${plural(result.total, "Agent Card")} match. Showing ${result.offset + 1} to ${result.offset + result.results.length}.\n${shown}${more}`;
    }
    case "get-agent-card":
      if (!result.found) return result.message;
      return `${result.card?.name || result.slug} (${result.slug}): ${
        result.v1Valid ? "passes A2A v1.0 validation" : `does not pass A2A v1.0 validation (${plural(result.errorCount, "error")})`
      }, discovery URL ${discoveryLabel(result.discovery)}. Card: ${result.cardUrl}. Page: ${result.pageUrl}`;
    case "validate-agent-card": {
      const head = result.valid
        ? `The Agent Card passes A2A v1.0 validation with ${plural(result.warnings.length, "warning")}.`
        : `The Agent Card fails A2A v1.0 validation: ${plural(result.errors.length, "error")}, ${plural(result.warnings.length, "warning")}.`;
      const lines = [...result.errors, ...result.warnings].slice(0, 10).map((item) => `- [${item.path}] ${item.message}`);
      return [head, ...lines].join("\n");
    }
    case "registry-stats":
      return `The a2acards.com directory lists ${plural(result.total, "Agent Card")}: ${result.v1Valid ?? 0} pass A2A v1.0 validation and ${result.reachable ?? 0} of ${result.discoveryChecked ?? 0} checked discovery URLs were reachable at the last check. ${result.statsUrl}`;
    default:
      return "";
  }
}

/**
 * Runs one skill. `loadJson(path)` returns the parsed JSON of a site file,
 * or null when it doesn't exist.
 */
export async function runSkill(route, loadJson) {
  const summary = await loadJson("/registry/summary.json");
  if (!summary) throw new A2AError("internal", "The registry index is unavailable.");
  switch (route.skill) {
    case "discover-agent-cards":
      return searchCards(summary, route.args);
    case "registry-stats":
      return statsResult(summary);
    case "validate-agent-card":
      return validateCard(route.args.card);
    case "get-agent-card": {
      const slug = resolveSlug(summary, route.args);
      const entry = slug ? await loadJson(`/registry/cards/${slug}.json`) : null;
      if (entry) return describeCard(entry);
      if (route.fallbackToSearch) return searchCards(summary, parseSearchText(route.args.slug.replace(/-/g, " ")));
      const ref = route.args.slug || route.args.cardUrl || "";
      return {
        skill: "get-agent-card",
        found: false,
        message: `No Agent Card in the a2acards.com directory matches "${String(ref).slice(0, 200)}". Search by name or skill instead.`,
      };
    }
    default:
      throw new A2AError("internal", "Unknown skill.");
  }
}

/**
 * Handles a SendMessage request and returns a SendMessageResponse
 * (`{ message }`). `newId` makes message and context ids.
 */
export async function handleSendMessage(params, { loadJson, newId }) {
  const { message, configuration } = readSendMessageRequest(params);
  const modes = outputModes(configuration);
  const route = routeRequest(readParts(message.parts));
  const result = await runSkill(route, loadJson);
  const parts = [];
  if (modes.text) parts.push({ text: resultText(result), mediaType: "text/plain" });
  if (modes.data) parts.push({ data: result, mediaType: "application/json" });
  return {
    message: {
      messageId: newId(),
      contextId: typeof message.contextId === "string" && message.contextId ? message.contextId : newId(),
      role: "ROLE_AGENT",
      parts,
      metadata: { skill: result.skill },
    },
  };
}

/** ListTasks for an agent that keeps no tasks. */
export function emptyTaskList(params) {
  const size = toInt(isRecord(params) ? params.pageSize : undefined);
  return { tasks: [], totalSize: 0, pageSize: size && size > 0 && size <= 100 ? size : 50, nextPageToken: "" };
}
