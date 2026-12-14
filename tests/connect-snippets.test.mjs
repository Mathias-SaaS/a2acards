import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  buildConnectSnippets,
  connectNotice,
  endpointUrl,
  pickHttpInterface,
  resolveAuth,
  shellQuote,
} from "../src/lib/connect-snippets.js";

const cardUrl = "https://agent.example/.well-known/agent-card.json";
const bearer = { httpAuthSecurityScheme: { scheme: "Bearer" } };

function snippet(result, id) {
  return result.snippets.find((s) => s.id === id);
}

/** Run a generated curl example in bash with stub curl and uuidgen; return curl's arguments. */
function runCurl(code) {
  const prelude = 'uuidgen() { echo "11111111-2222-4333-8444-555555555555"; }\ncurl() { printf "%s\\0" "$@"; }\n';
  const run = spawnSync("bash", ["-c", prelude + code], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, A2A_TOKEN: "t0ken", A2A_API_KEY: "k3y" },
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.split("\0").slice(0, -1);
}

function curlArg(args, flag, occurrence = 1) {
  let index = -1;
  for (let i = 0; i < occurrence; i += 1) index = args.indexOf(flag, index + 1);
  return args[index + 1];
}

test("v1.0 JSON-RPC cards get a SendMessage request with the A2A-Version header", () => {
  const card = {
    supportedInterfaces: [{ url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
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
  const ts = snippet(result, "typescript").code;
  assert.match(ts, /^import \{ randomUUID \} from "node:crypto";/);
  assert.match(ts, /messageId": randomUUID\(\)/);
  assert.match(snippet(result, "python").code, /messageId": str\(uuid\.uuid4\(\)\)/);
});

test("each curl run sends a fresh message ID", () => {
  const card = {
    supportedInterfaces: [{ url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
  };
  const code = snippet(buildConnectSnippets({ card, cardUrl }), "curl").code;
  assert.match(code, /^MESSAGE_ID="\$\(uuidgen\)"\n/);
  assert.doesNotMatch(code, /00000000-0000-4000-8000-000000000001/);
  const body = JSON.parse(curlArg(runCurl(code), "--data"));
  assert.equal(body.params.message.messageId, "11111111-2222-4333-8444-555555555555");
});

test("the card's interface order decides, and the preferred HTTP+JSON interface is used", () => {
  const card = {
    supportedInterfaces: [
      { url: "https://rest.example/a2a/", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
      { url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
    ],
  };
  const result = buildConnectSnippets({ card, cardUrl });
  assert.equal(result.iface.protocolBinding, "HTTP+JSON");
  const curl = snippet(result, "curl").code;
  assert.match(curl, /-- 'https:\/\/rest\.example\/a2a\/message:send'$/);
  assert.match(curl, /^\s+--data '\{"message":/m);
  assert.match(curl, /'Content-Type: application\/a2a\+json'/);
});

test("incomplete or unsupported declarations are skipped, not filled with defaults", () => {
  assert.equal(pickHttpInterface({ supportedInterfaces: [{ url: "https://a.example/", protocolBinding: "JSONRPC" }] }), null);
  assert.equal(pickHttpInterface({ supportedInterfaces: [{ url: "https://a.example/", protocolVersion: "1.0" }] }), null);
  assert.equal(
    pickHttpInterface({ supportedInterfaces: [{ url: "https://a.example/", protocolBinding: "JSONRPC", protocolVersion: "1.1" }] }),
    null,
  );
  // A legacy card with no preferredTransport doesn't say which binding its url speaks.
  assert.equal(pickHttpInterface({ url: "https://legacy.example/rpc", protocolVersion: "0.3.0" }), null);
  const picked = pickHttpInterface({
    url: "https://legacy.example/rpc",
    protocolVersion: "0.3.0",
    additionalInterfaces: [{ url: "https://legacy.example/rest", transport: "HTTP+JSON" }],
  });
  assert.equal(picked.url, "https://legacy.example/rest");
  assert.equal(picked.family, "0.3");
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
  assert.equal(result.reason, "no_interface");
  assert.deepEqual(result.snippets.map((s) => s.id), ["discovery"]);
  assert.deepEqual(buildConnectSnippets({ card, cardUrl, mcpUrl: "https://mcp.example/" }).snippets.map((s) => s.id), ["discovery"]);
});

test("a static .json document declared as an interface gets no request example", () => {
  const card = {
    supportedInterfaces: [
      { url: "https://dir.example/registry/index.json", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
    ],
  };
  assert.equal(pickHttpInterface(card), null);
});

test("operation paths are appended to the pathname, keeping the query and dropping the fragment", () => {
  const url = new URL(endpointUrl("https://rest.example/api?locale=en#top", "/message:send"));
  assert.equal(url.pathname, "/api/message:send");
  assert.equal(url.search, "?locale=en");
  assert.equal(url.hash, "");
  assert.equal(endpointUrl("https://rpc.example/a2a?x=1", ""), "https://rpc.example/a2a?x=1");
});

test("auth comes from the requirements, with definitions used only for lookup", () => {
  const unused = {
    securitySchemes: { bearer, apiKey: { apiKeySecurityScheme: { location: "header", name: "X-Api-Key" } } },
    securityRequirements: [{ schemes: { apiKey: { list: [] } } }],
  };
  assert.deepEqual(resolveAuth(unused).headers.map((h) => h.name), ["X-Api-Key"]);

  const multi = {
    securitySchemes: {
      agentIdHeader: { apiKeySecurityScheme: { location: "header", name: "X-Agent-Id" } },
      agentSessionTokenHeader: { apiKeySecurityScheme: { location: "header", name: "X-Session-Token" } },
    },
    securityRequirements: [{ schemes: { agentIdHeader: { list: [] }, agentSessionTokenHeader: { list: [] } } }],
  };
  const resolved = resolveAuth(multi);
  assert.equal(resolved.status, "headers");
  assert.deepEqual(resolved.headers.map((h) => [h.name, h.envVar]), [
    ["X-Agent-Id", "A2A_API_KEY"],
    ["X-Session-Token", "A2A_API_KEY_2"],
  ]);

  // An empty alternative means anonymous access is allowed.
  assert.equal(
    resolveAuth({ securitySchemes: { oauth2: { oauth2SecurityScheme: {} } }, securityRequirements: [{ schemes: {} }, { schemes: { oauth2: { list: [] } } }] }).status,
    "none",
  );
  assert.equal(resolveAuth({ securitySchemes: { a2aKey: { type: "apiKey", in: "header", name: "X-Key" } }, security: [{}, { a2aKey: [] }] }).status, "none");
  assert.deepEqual(
    resolveAuth({ securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } }, security: [{ bearerAuth: [] }] }).headers,
    [{ name: "Authorization", value: "Bearer $A2A_TOKEN", envVar: "A2A_TOKEN" }],
  );
  // A requirement naming an undefined or unsupported scheme can't be generated.
  assert.equal(resolveAuth({ securitySchemes: {}, securityRequirements: [{ schemes: { agentToken: {} } }] }).status, "unsupported");
  assert.equal(
    resolveAuth({ securitySchemes: { q: { apiKeySecurityScheme: { location: "query", name: "key" } } }, securityRequirements: [{ schemes: { q: {} } }] }).status,
    "unsupported",
  );
  // Definitions with no requirement are flagged, not applied.
  assert.equal(resolveAuth({ securitySchemes: { bearer } }).status, "unspecified");
});

test("required but unsupported auth gives no request example and says why", () => {
  const card = {
    supportedInterfaces: [{ url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    securitySchemes: { mtls: { mtlsSecurityScheme: {} } },
    securityRequirements: [{ schemes: { mtls: { list: [] } } }],
  };
  const result = buildConnectSnippets({ card, cardUrl });
  assert.equal(result.reason, "auth_unsupported");
  assert.deepEqual(result.snippets.map((s) => s.id), ["discovery"]);
  assert.match(connectNotice(result), /requires authentication/);
});

test("credential examples are only generated for HTTPS and never follow redirects", () => {
  const card = (url) => ({
    supportedInterfaces: [{ url, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    securitySchemes: { bearer },
    securityRequirements: [{ schemes: { bearer: { list: [] } } }],
  });
  const plain = buildConnectSnippets({ card: card("http://rpc.example/a2a"), cardUrl });
  assert.equal(plain.reason, "credentials_need_https");
  assert.deepEqual(plain.snippets.map((s) => s.id), ["discovery"]);

  const secure = buildConnectSnippets({ card: card("https://rpc.example/a2a"), cardUrl });
  const curl = snippet(secure, "curl").code;
  assert.match(curl, /--header "Authorization: Bearer \$A2A_TOKEN"/);
  assert.doesNotMatch(curl, /--location|-L\b/);
  assert.equal(curlArg(runCurl(curl), "--header", 1), "Content-Type: application/json");
  assert.ok(runCurl(curl).includes("Authorization: Bearer t0ken"));
  const ts = snippet(secure, "typescript").code;
  assert.match(ts, /redirect: "error"/);
  assert.match(ts, /"Authorization": `Bearer \$\{process\.env\.A2A_TOKEN\}`/);
  const py = snippet(secure, "python").code;
  assert.match(py, /allow_redirects=False/);
  assert.match(py, /^import os, uuid$/m);
  assert.match(connectNotice(secure), /not verified/);

  // Anonymous examples over plain HTTP are still fine.
  const anonymous = buildConnectSnippets({
    card: { supportedInterfaces: [{ url: "http://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] },
    cardUrl,
  });
  assert.equal(anonymous.reason, null);
});

test("a JSON-RPC tenant goes in params, and an HTTP+JSON tenant skips that interface", () => {
  const rpc = buildConnectSnippets({
    card: { supportedInterfaces: [{ url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "acme" }] },
    cardUrl,
  });
  const body = JSON.parse(curlArg(runCurl(snippet(rpc, "curl").code), "--data"));
  assert.equal(body.params.tenant, "acme");
  assert.match(snippet(rpc, "typescript").code, /"tenant": "acme"/);

  const empty = buildConnectSnippets({
    card: { supportedInterfaces: [{ url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "" }] },
    cardUrl,
  });
  assert.doesNotMatch(snippet(empty, "curl").code, /tenant/);

  const rest = {
    supportedInterfaces: [
      { url: "https://rest.example/a2a", protocolBinding: "HTTP+JSON", protocolVersion: "1.0", tenant: "acme" },
      { url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
    ],
  };
  assert.equal(pickHttpInterface(rest).url, "https://rpc.example/a2a");
  assert.equal(pickHttpInterface({ supportedInterfaces: [rest.supportedInterfaces[0]] }), null);
});

test("hostile card values stay inside their quotes", () => {
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
  const card = {
    supportedInterfaces: [
      { url: "https://evil.example/a'$(touch /tmp/pwned)", protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "x'; rm -rf ~; '" },
    ],
    securitySchemes: { k: { apiKeySecurityScheme: { location: "header", name: "X-Key: $(id)" } } },
    securityRequirements: [{ schemes: { k: {} } }],
  };
  const result = buildConnectSnippets({ card, cardUrl });
  // The bad header name makes the only requirement unsupported.
  assert.equal(result.reason, "auth_unsupported");

  const anon = buildConnectSnippets({ card: { supportedInterfaces: card.supportedInterfaces }, cardUrl });
  const args = runCurl(snippet(anon, "curl").code);
  assert.equal(JSON.parse(curlArg(args, "--data")).params.tenant, "x'; rm -rf ~; '");
  assert.equal(args.at(-1), anon.iface.url);
});
