import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { validateAgentCard } from "../src/lib/a2a-validator.js";

// The site's own Agent Card, served at /.well-known/agent-card.json, and its
// copy in the directory. A site about A2A should publish a card that an A2A
// client can actually use, so these checks go beyond schema validity.

const rootDir = path.resolve(import.meta.dirname, "..");
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(rootDir, relative), "utf8"));

const publicCard = readJson("public/.well-known/agent-card.json");
const registryEntry = readJson("registry/cards/a2acards-registry.json");

// A2A interfaces take requests (JSON-RPC POSTs, REST routes such as
// /message:send). A static document can't answer them.
const STATIC_DOCUMENT = /\.(json|jsonl|txt|md|html?|xml|ya?ml|csv)$/i;

test("own Agent Card passes the site's v1.0 validator with no warnings", () => {
  const result = validateAgentCard(publicCard);
  assert.deepEqual(result.errors, [], "errors");
  assert.deepEqual(result.warnings, [], "warnings");
  assert.equal(result.valid, true);
  assert.equal(result.detectedVersion, "1.0");
});

test("own Agent Card only lists callable A2A interfaces", () => {
  assert.ok(publicCard.supportedInterfaces.length > 0);
  for (const iface of publicCard.supportedInterfaces) {
    const url = new URL(iface.url);
    assert.equal(url.protocol, "https:", iface.url);
    assert.equal(url.hostname, "a2acards.com", iface.url);
    assert.doesNotMatch(url.pathname, STATIC_DOCUMENT, `${iface.url} is a static file, not an A2A endpoint`);
    assert.ok(!url.pathname.startsWith("/registry/"), `${iface.url} is the static catalog, not an A2A endpoint`);
    assert.ok(!url.pathname.startsWith("/.well-known/"), `${iface.url} is a discovery document, not an A2A endpoint`);
    assert.equal(iface.protocolVersion, "1.0");
  }
});

test("own Agent Card skills describe A2A requests, not raw HTTP fetches", () => {
  for (const skill of publicCard.skills) {
    for (const example of skill.examples ?? []) {
      assert.doesNotMatch(example, /^(GET|POST|PUT|DELETE|PATCH)\s/i, `${skill.id}: ${example}`);
    }
  }
});

test("directory entry carries the same card the site serves", () => {
  assert.equal(registryEntry.cardUrl, "https://a2acards.com/.well-known/agent-card.json");
  assert.deepEqual(registryEntry.card, publicCard);
});
