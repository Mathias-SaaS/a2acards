import assert from "node:assert/strict";
import test from "node:test";
import {
  handleSendMessage,
  parseSearchText,
  readParts,
  resolveSlug,
  routeRequest,
  searchCards,
} from "../worker/a2a-agent.js";
import worker from "../worker/index.js";
import { MAX_BODY_BYTES } from "../worker/http.js";

const entry = (slug, extra = {}) => ({
  slug,
  name: slug.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" "),
  description: `${slug} description`,
  organization: `${slug}.example`,
  category: "Data & Research",
  cardUrl: `https://${slug}.example/.well-known/agent-card.json`,
  bindings: ["JSONRPC"],
  tags: [],
  streaming: false,
  specVersion: "1.0",
  v1Valid: true,
  health: { status: "online" },
  trust: { discovery: { status: "reachable", checkedAt: "2026-12-13T21:42:53.982Z" } },
  ...extra,
});

const summary = {
  generatedAt: "2026-12-14T00:00:00.000Z",
  stats: {
    total: 5,
    online: 4,
    v1Compliant: 4,
    discovery: { sampleSize: 4, reachable: 3, unreachable: 1, lastCheckedAt: "2026-12-13T21:42:53.982Z" },
    byBinding: { JSONRPC: 4, "HTTP+JSON": 1 },
    byCategory: {},
  },
  entries: [
    entry("weather-oracle", { tags: ["weather", "forecast"], description: "Hourly weather forecasts." }),
    entry("storm-tracker", {
      tags: ["weather"],
      v1Valid: false,
      specVersion: "0.3-legacy",
      health: { status: "unreachable" },
      trust: { discovery: { status: "unreachable", checkedAt: "2026-12-13T21:42:53.982Z" } },
    }),
    entry("trip-planner", { category: "Travel & Commerce", bindings: ["HTTP+JSON"], tags: ["travel", "booking"], streaming: true }),
    entry("ledger-bot", { category: "Finance & Ops", description: "Books invoices and weather-proof ledgers." }),
    // A curated listing: synthetic online health, but its discovery URL was never crawled.
    entry("curated-desk", {
      category: "Developer Tools",
      description: "Curated desk listing.",
      health: { status: "online" },
      trust: { discovery: { status: "not_checked" } },
    }),
  ],
};

const fullCards = {
  "weather-oracle": {
    slug: "weather-oracle",
    category: "Data & Research",
    source: "crawled",
    cardUrl: "https://weather-oracle.example/.well-known/agent-card.json",
    specVersion: "1.0",
    v1Valid: true,
    errorCount: 0,
    warningCount: 0,
    health: { status: "online", httpStatus: 200 },
    card: { name: "Weather Oracle" },
  },
};

async function loadJson(path) {
  if (path === "/registry/summary.json") return summary;
  const slug = /^\/registry\/cards\/([a-z0-9-]+)\.json$/.exec(path)?.[1];
  return (slug && fullCards[slug]) || null;
}

let counter = 0;
const ctx = { loadJson, newId: () => `id-${++counter}` };

const userMessage = (parts, extra = {}) => ({ message: { messageId: "m-1", role: "ROLE_USER", parts, ...extra } });

test("reachability comes from the recorded discovery check, not synthetic health", async () => {
  // curated-desk has online health but was never crawled, so it is neither reachable nor unreachable.
  const byStatus = (args) => searchCards(summary, args).results.map((r) => r.slug).sort();
  assert.deepEqual(byStatus({ reachable: true }), ["ledger-bot", "trip-planner", "weather-oracle"]);
  assert.deepEqual(byStatus({ reachable: false }), ["storm-tracker"]);
  const curated = searchCards(summary, { terms: ["curated"] }).results[0];
  assert.equal(curated.reachable, null);
  assert.equal(curated.discovery, "not_checked");
  const checked = searchCards(summary, { terms: ["storm"] }).results[0];
  assert.equal(checked.reachable, false);
  assert.equal(checked.discovery, "unreachable");

  const stats = (await handleSendMessage(userMessage([{ text: "stats" }]), ctx)).message;
  assert.equal(stats.parts[1].data.reachable, 3);
  assert.equal(stats.parts[1].data.unreachable, 1);
  assert.match(stats.parts[0].text, /3 of 4 checked discovery URLs were reachable/);

  const text = (await handleSendMessage(userMessage([{ text: "curated desk" }]), ctx)).message.parts[0].text;
  assert.match(text, /reachability not checked/);
});

test("text searches turn words into filters and terms", () => {
  assert.deepEqual(parseSearchText("Find weather agents binding:json-rpc v1.0 reachable"), {
    binding: "JSONRPC",
    v1Valid: true,
    reachable: true,
    terms: ["weather"],
  });
  assert.deepEqual(parseSearchText('category:travel-commerce tag:booking limit:5 grpc'), {
    category: "Travel & Commerce",
    binding: "GRPC",
    tags: ["booking"],
    limit: 5,
  });
  assert.throws(() => parseSearchText("category:gardening"), /Unknown category/);
});

test("search requires every term, applies filters and pages results", () => {
  const all = searchCards(summary, { terms: ["weather"] });
  assert.deepEqual(all.results.map((r) => r.slug), ["weather-oracle", "storm-tracker", "ledger-bot"]);
  assert.equal(all.results[0].pageUrl, "https://a2acards.com/cards/weather-oracle/");

  const strict = searchCards(summary, { terms: ["weather"], v1Valid: true, reachable: true });
  assert.deepEqual(strict.results.map((r) => r.slug), ["weather-oracle", "ledger-bot"]);

  assert.equal(searchCards(summary, { terms: ["weather", "forecast"] }).total, 1);
  assert.equal(searchCards(summary, { binding: "HTTP+JSON" }).results[0].slug, "trip-planner");
  assert.equal(searchCards(summary, { tags: ["booking"] }).total, 1);

  const page = searchCards(summary, { limit: 2 });
  assert.equal(page.results.length, 2);
  assert.equal(page.nextOffset, 2);
  const last = searchCards(summary, { limit: 2, offset: 2 });
  assert.equal(last.results.length, 2);
  assert.equal(last.nextOffset, 4);
  assert.equal(searchCards(summary, { limit: 500 }).limit, 50);
});

test("requests are routed to the right skill", () => {
  assert.equal(routeRequest({ text: "stats", data: null }).skill, "registry-stats");
  assert.deepEqual(routeRequest({ text: "get weather-oracle", data: null }), {
    skill: "get-agent-card",
    args: { slug: "weather-oracle" },
  });
  assert.equal(routeRequest({ text: "weather-oracle", data: null }).fallbackToSearch, true);
  assert.equal(routeRequest({ text: "", data: { name: "X", supportedInterfaces: [] } }).skill, "validate-agent-card");
  assert.equal(routeRequest({ text: "", data: { slug: "weather-oracle" } }).skill, "get-agent-card");
  assert.equal(routeRequest({ text: "", data: { query: "weather", v1Valid: "true" } }).args.v1Valid, true);
  assert.throws(() => routeRequest({ text: "", data: { skill: "delete-everything" } }), /Unknown skill/);
  assert.deepEqual(readParts([{ text: '{"slug":"weather-oracle"}' }]), { text: "", data: { slug: "weather-oracle" } });
  assert.throws(() => readParts([{ url: "https://x.example/card.json" }]), (error) => error.code === -32005);
});

test("slugs resolve from directory pages and discovery URLs", () => {
  assert.equal(resolveSlug(summary, { cardUrl: "https://a2acards.com/cards/trip-planner/" }), "trip-planner");
  assert.equal(resolveSlug(summary, { cardUrl: "https://www.weather-oracle.example/.well-known/agent-card.json" }), "weather-oracle");
  assert.equal(resolveSlug(summary, { slug: "missing-agent" }), null);
});

test("SendMessage answers with an agent Message holding text and data parts", async () => {
  const response = await handleSendMessage(userMessage([{ text: "weather v1" }], { contextId: "ctx-1" }), ctx);
  const { message } = response;
  assert.equal(message.role, "ROLE_AGENT");
  assert.equal(message.contextId, "ctx-1");
  assert.match(message.parts[0].text, /^2 Agent Cards match/);
  assert.equal(message.parts[1].mediaType, "application/json");
  assert.equal(message.parts[1].data.skill, "discover-agent-cards");
  assert.equal(message.parts[1].data.total, 2);

  const card = await handleSendMessage(userMessage([{ data: { slug: "weather-oracle" } }]), ctx);
  assert.equal(card.message.parts[1].data.card.name, "Weather Oracle");
  assert.equal(card.message.metadata.skill, "get-agent-card");

  const missing = await handleSendMessage(userMessage([{ text: "get nothing-here" }]), ctx);
  assert.equal(missing.message.parts[1].data.found, false);
});

test("SendMessage validates a card and links each rule", async () => {
  const { message } = await handleSendMessage(
    userMessage([{ data: { skill: "validate-agent-card", card: { name: "Old", url: "https://old.example/a2a", protocolVersion: "0.3.0" } } }]),
    ctx,
  );
  const result = message.parts[1].data;
  assert.equal(result.valid, false);
  assert.ok(result.errors.length > 0);
  assert.match(result.warnings[0].ruleUrl, /^https:\/\/a2acards\.com\/validator\/rules\/[a-z0-9-]+\/$/);
});

test("SendMessage honours acceptedOutputModes and rejects bad input", async () => {
  const textOnly = await handleSendMessage(
    { ...userMessage([{ text: "stats" }]), configuration: { acceptedOutputModes: ["text/plain"] } },
    ctx,
  );
  assert.deepEqual(textOnly.message.parts.map((p) => p.mediaType), ["text/plain"]);
  await assert.rejects(
    handleSendMessage({ ...userMessage([{ text: "stats" }]), configuration: { acceptedOutputModes: ["image/png"] } }, ctx),
    (error) => error.code === -32005,
  );
  await assert.rejects(handleSendMessage({ message: { messageId: "m", role: "ROLE_AGENT", parts: [{ text: "x" }] } }, ctx), (e) => e.code === -32602);
  await assert.rejects(handleSendMessage(userMessage([{ text: "x" }], { taskId: "t-1" }), ctx), (e) => e.code === -32001);
});

// The Worker's HTTP layer, with the static assets served from the fixtures above.
const env = {
  ASSETS: {
    async fetch(request) {
      const value = await loadJson(new URL(request.url).pathname);
      return value ? Response.json(value) : new Response("not found", { status: 404 });
    },
  },
};

const rpc = (body, headers = {}) =>
  worker.fetch(
    new Request("https://a2acards.com/a2a/v1", {
      method: "POST",
      headers: { "Content-Type": "application/json", "A2A-Version": "1.0", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );

test("JSON-RPC binding implements SendMessage and A2A errors", async () => {
  const ok = await rpc({ jsonrpc: "2.0", id: 7, method: "SendMessage", params: userMessage([{ text: "travel" }]) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), "*");
  const body = await ok.json();
  assert.equal(body.id, 7);
  assert.equal(body.result.message.parts[1].data.results[0].slug, "trip-planner");

  const codes = async (method, params = {}, headers) => (await (await rpc({ jsonrpc: "2.0", id: 1, method, params }, headers)).json()).error.code;
  assert.equal(await codes("GetTask", { id: "t" }), -32001);
  const taskError = (await (await rpc({ jsonrpc: "2.0", id: 1, method: "GetTask", params: { id: "t" } })).json()).error;
  assert.equal(taskError.data[0]["@type"], "type.googleapis.com/google.rpc.ErrorInfo");
  assert.equal(taskError.data[0].reason, "TASK_NOT_FOUND");
  assert.equal(taskError.data[0].domain, "a2a-protocol.org");
  assert.equal(taskError.data[0].metadata.taskId, "t");
  assert.equal(await codes("CancelTask", { id: "t" }), -32001);
  assert.equal(await codes("SendStreamingMessage"), -32004);
  assert.equal(await codes("CreateTaskPushNotificationConfig"), -32003);
  assert.equal(await codes("GetExtendedAgentCard"), -32007);
  assert.equal(await codes("message/send"), -32009);
  assert.equal(await codes("Nope"), -32601);
  assert.equal(await codes("SendMessage", userMessage([{ text: "x" }]), { "A2A-Version": "0.3" }), -32009);
  assert.equal(await codes("SendMessage", { message: {} }), -32602);

  const list = await (await rpc({ jsonrpc: "2.0", id: 2, method: "ListTasks", params: {} })).json();
  assert.deepEqual(list.result, { tasks: [], totalSize: 0, pageSize: 50, nextPageToken: "" });

  assert.equal((await (await rpc("{not json")).json()).error.code, -32700);
  assert.equal((await (await rpc([{ jsonrpc: "2.0" }])).json()).error.code, -32600);
  assert.equal((await (await rpc({ id: 1, method: "SendMessage" })).json()).error.code, -32600);
  const big = await rpc({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { pad: "x".repeat(MAX_BODY_BYTES) } });
  assert.equal((await big.json()).error.code, -32600);
});

test("JSON-RPC works without an A2A-Version header", async () => {
  const response = await worker.fetch(
    new Request("https://a2acards.com/a2a/v1", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: "a", method: "SendMessage", params: userMessage([{ text: "stats" }]) }),
    }),
    env,
  );
  assert.equal((await response.json()).result.message.metadata.skill, "registry-stats");
});

test("A2A limits streamed bytes without a Content-Length and cancels oversized bodies", async () => {
  const encode = (text) => new TextEncoder().encode(text);
  const request = (chunks, options = {}) => {
    let pulls = 0;
    let cancelled = false;
    const stream = new ReadableStream({
      pull(controller) {
        pulls++;
        if (pulls <= chunks.length) controller.enqueue(encode(chunks[pulls - 1]));
        else controller.close();
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    return {
      response: worker.fetch(new Request("https://a2acards.com/a2a/v1", {
        method: "POST",
        body: stream,
        duplex: "half",
        ...options,
      }), env),
      pulls: () => pulls,
      cancelled: () => cancelled,
    };
  };
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ListTasks" });
  const split = body.indexOf("ListTasks") + 2;
  const good = request([body.slice(0, split), body.slice(split)]);
  assert.equal((await (await good.response).json()).result.totalSize, 0);
  const exact = { jsonrpc: "2.0", id: 3, method: "ListTasks", params: { pad: "" } };
  exact.params.pad = "x".repeat(MAX_BODY_BYTES - encode(JSON.stringify(exact)).length);
  const atLimit = request([JSON.stringify(exact)]);
  assert.equal((await (await atLimit.response).json()).result.totalSize, 0);
  const oversized = request(["x".repeat(MAX_BODY_BYTES), "x", ...Array(18).fill("not read")]);
  assert.equal((await (await oversized.response).json()).error.code, -32600);
  assert.equal(oversized.cancelled(), true);
  assert.ok(oversized.pulls() < 20);
  const declared = request(["not read"], { headers: { "Content-Length": String(MAX_BODY_BYTES + 1) } });
  assert.equal((await (await declared.response).json()).error.code, -32600);
  assert.equal(declared.pulls(), 0);

  const multibyte = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "SendMessage", params: userMessage([{ text: "é" }]) });
  const bytes = encode(multibyte);
  const accent = bytes.indexOf(0xc3);
  const fragmented = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, accent + 1));
      controller.enqueue(bytes.subarray(accent + 1));
      controller.close();
    },
  });
  const result = await worker.fetch(new Request("https://a2acards.com/a2a/v1", {
    method: "POST", body: fragmented, duplex: "half",
  }), env);
  assert.equal((await result.json()).id, 2);

  const restStream = new ReadableStream({
    start(controller) {
      controller.enqueue(encode("x".repeat(MAX_BODY_BYTES + 1)));
      controller.close();
    },
  });
  const rest = await worker.fetch(new Request("https://a2acards.com/a2a/v1/message:send", {
    method: "POST", body: restStream, duplex: "half",
  }), env);
  assert.equal(rest.status, 400);
  assert.match((await rest.json()).error.message, /64 KiB/);
});

test("HTTP+JSON binding maps operations and errors to HTTP", async () => {
  const call = (path, init = {}) => worker.fetch(new Request(`https://a2acards.com/a2a/v1${path}`, init), env);
  const sent = await call("/message:send", {
    method: "POST",
    headers: { "Content-Type": "application/a2a+json", "A2A-Version": "1.0" },
    body: JSON.stringify(userMessage([{ data: { skill: "registry-stats" } }])),
  });
  assert.equal(sent.status, 200);
  assert.match(sent.headers.get("content-type"), /^application\/a2a\+json/);
  assert.equal((await sent.json()).message.parts[1].data.total, 5);

  const notFound = await call("/tasks/abc");
  assert.equal(notFound.status, 404);
  assert.match(notFound.headers.get("content-type"), /^application\/json/);
  const { error } = await notFound.json();
  assert.equal(error.code, 404);
  assert.equal(error.status, "NOT_FOUND");
  assert.equal(error.details.length, 1);
  assert.equal(error.details[0]["@type"], "type.googleapis.com/google.rpc.ErrorInfo");
  assert.equal(error.details[0].reason, "TASK_NOT_FOUND");
  assert.equal(error.details[0].domain, "a2a-protocol.org");
  assert.equal(error.details[0].metadata.taskId, "abc");
  assert.equal((await (await call("/tasks/abc:cancel", { method: "POST" })).json()).error.details[0].reason, "TASK_NOT_FOUND");

  assert.equal((await call("/tasks")).status, 200);
  assert.equal((await call("/message:stream", { method: "POST", body: "{}" })).status, 400);
  assert.equal((await call("/message:send")).status, 405);
  const version = await call("/tasks", { headers: { "A2A-Version": "2.0" } });
  assert.equal(version.status, 400);
  const versionError = (await version.json()).error;
  assert.equal(versionError.status, "FAILED_PRECONDITION");
  assert.equal(versionError.details[0].reason, "VERSION_NOT_SUPPORTED");
  assert.equal(versionError.details[0].metadata.supportedVersions, "1.0");
});

test("the Worker only handles /a2a and serves everything else from assets", async () => {
  const info = await worker.fetch(new Request("https://a2acards.com/a2a"), env);
  assert.equal((await info.json()).interfaces[0].url, "https://a2acards.com/a2a/v1");
  const asset = await worker.fetch(new Request("https://a2acards.com/registry/summary.json"), env);
  assert.equal((await asset.json()).stats.total, 5);
  const preflight = await worker.fetch(new Request("https://a2acards.com/a2a/v1", { method: "OPTIONS" }), env);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-headers"), /A2A-Version/);
});

test("the examples in the site's own Agent Card route to their skill", async () => {
  const fs = await import("node:fs");
  const card = JSON.parse(fs.readFileSync(new URL("../public/.well-known/agent-card.json", import.meta.url), "utf8"));
  for (const skill of card.skills) {
    if (skill.id === "validate-agent-card") continue; // needs a data part
    for (const example of skill.examples) {
      assert.equal(routeRequest({ text: example, data: null }).skill, skill.id, example);
    }
  }
  assert.deepEqual(parseSearchText("List agents in the Data & Research category that pass A2A v1.0 validation"), {
    category: "Data & Research",
    v1Valid: true,
  });
  assert.deepEqual(parseSearchText("Which agents have a skill tagged translation?"), { tags: ["translation"] });
  assert.deepEqual(parseSearchText("Find A2A agents that support JSONRPC and streaming"), { binding: "JSONRPC", streaming: true });
});
