import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConnectSnippets,
  describeAuthHeader,
  pickHttpInterface,
  shellQuote,
} from "../src/lib/connect-snippets.js";

const cardUrl = "https://agent.example/.well-known/agent-card.json";

function snippet(result, id) {
  return result.snippets.find((s) => s.id === id);
}

test("v1.0 JSON-RPC cards get a SendMessage request with the A2A-Version header", () => {
  const card = {
    supportedInterfaces: [
      { url: "https://rest.example/a2a", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
      { url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
    ],
  };
  const result = buildConnectSnippets({ card, cardUrl });
  assert.equal(result.iface.url, "https://rpc.example/a2a");
  assert.deepEqual(result.snippets.map((s) => s.id), ["discovery", "curl", "typescript", "python"]);
  const curl = snippet(result, "curl").code;
  assert.match(curl, /'A2A-Version: 1\.0'/);
  assert.match(curl, /"method":"SendMessage"/);
  assert.match(curl, /"role":"ROLE_USER"/);
  assert.match(curl, /-- 'https:\/\/rpc\.example\/a2a'$/);
  assert.doesNotMatch(curl, /Authorization/);
  assert.match(snippet(result, "typescript").code, /messageId": crypto\.randomUUID\(\)/);
  assert.match(snippet(result, "python").code, /messageId": str\(uuid\.uuid4\(\)\)/);
});

test("v1.0 HTTP+JSON interfaces post to message:send", () => {
  const card = {
    supportedInterfaces: [{ url: "https://rest.example/a2a/", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" }],
  };
  const curl = snippet(buildConnectSnippets({ card, cardUrl }), "curl").code;
  assert.match(curl, /-- 'https:\/\/rest\.example\/a2a\/message:send'$/);
  assert.match(curl, /^\s+--data '\{"message":/m);
  assert.match(curl, /'Content-Type: application\/a2a\+json'/);
});

test("legacy v0.3 cards use message/send and kind-tagged parts", () => {
  const card = { url: "https://legacy.example/rpc", preferredTransport: "JSONRPC", protocolVersion: "0.3.0" };
  const curl = snippet(buildConnectSnippets({ card, cardUrl }), "curl").code;
  assert.match(curl, /"method":"message\/send"/);
  assert.match(curl, /"kind":"text"/);
  assert.doesNotMatch(curl, /A2A-Version/);
});

test("cards without a plain-HTTP interface only get the discovery fetch", () => {
  const card = { supportedInterfaces: [{ url: "https://grpc.example:443", protocolBinding: "GRPC", protocolVersion: "1.0" }] };
  const result = buildConnectSnippets({ card, cardUrl });
  assert.equal(result.iface, null);
  assert.deepEqual(result.snippets.map((s) => s.id), ["discovery"]);
  assert.deepEqual(buildConnectSnippets({ card, cardUrl, mcpUrl: "https://mcp.example/" }).snippets.map((s) => s.id), ["discovery"]);
});

test("interfaces that point at a static JSON document get no request example", () => {
  const card = {
    supportedInterfaces: [{ url: "https://a2acards.com/registry/index.json", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" }],
  };
  assert.equal(pickHttpInterface(card), null);
  assert.deepEqual(buildConnectSnippets({ card, cardUrl }).snippets.map((s) => s.id), ["discovery"]);
});

test("declared credentials become environment-variable placeholders", () => {
  assert.deepEqual(describeAuthHeader({ securitySchemes: { a: { httpAuthSecurityScheme: { scheme: "Bearer" } } } }), {
    name: "Authorization",
    value: "Bearer $A2A_TOKEN",
    envVar: "A2A_TOKEN",
  });
  assert.equal(
    describeAuthHeader({ securitySchemes: { a: { apiKeySecurityScheme: { location: "header", name: "X-Api-Key" } } } }).name,
    "X-Api-Key",
  );
  assert.equal(describeAuthHeader({ securitySchemes: { a: { type: "apiKey", in: "header", name: "X-Key" } } }).value, "$A2A_API_KEY");
  assert.equal(describeAuthHeader({ securitySchemes: { a: { type: "oauth2", flows: {} } } }).name, "Authorization");
  assert.equal(describeAuthHeader({ securitySchemes: { a: { type: "apiKey", in: "query", name: "key" } } }).name, null);
  assert.equal(describeAuthHeader({ securitySchemes: { a: { type: "none" } } }), null);
  assert.equal(describeAuthHeader({}), null);
});

test("publisher-controlled values cannot break out of the generated code", () => {
  assert.equal(shellQuote("a'b"), `'a'\\''b'`);
  const hostile = {
    supportedInterfaces: [
      { url: "javascript:alert(1)", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
      { url: "https://rpc.example/a'$(id)`x`", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
    ],
    securitySchemes: { a: { type: "apiKey", in: "header", name: "X-Key\"; $(id)" } },
  };
  assert.equal(pickHttpInterface(hostile).url, "https://rpc.example/a'$(id)`x`");
  const result = buildConnectSnippets({ card: hostile, cardUrl });
  const curl = snippet(result, "curl").code;
  assert.ok(curl.endsWith(`-- 'https://rpc.example/a'\\''$(id)%60x%60'`));
  assert.equal(result.auth.name, null);
  assert.doesNotMatch(curl, /X-Key/);
});
