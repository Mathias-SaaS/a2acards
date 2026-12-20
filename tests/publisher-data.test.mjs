import assert from "node:assert/strict";
import test from "node:test";
import { classifyCategory } from "../scripts/crawl-cards.mjs";
import { renderCardPage } from "../scripts/prerender-seo.mjs";
import { inertText, renderCardMarkdown } from "../scripts/agent-access.mjs";
import { cardFacts, cardSummarySentences } from "../scripts/card-seo.mjs";
import { escapeHtml } from "../scripts/render-home.mjs";
import { isRecognizableAgentCard, validateAgentCard } from "../src/lib/a2a-validator.js";
import { publisherSkills } from "../src/lib/publisher-data.js";
import { buildListingTrust } from "../src/lib/listing-trust.js";
import { mergeRegistryEntries } from "../scripts/registry-entries.mjs";
import { buildConnectSnippets } from "../src/lib/connect-snippets.js";

const unprintable = { toString: null, valueOf: null };
const card = {
  name: "Publisher Agent",
  description: "A publisher-provided description.",
  version: "1.0.0",
  supportedInterfaces: [{ url: "https://agent.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
  capabilities: {},
  skills: [{ id: "search", name: "Search", description: "Search public data", tags: ["research"] }],
};

function entryFor(input) {
  const entry = mergeRegistryEntries({ crawled: [{
    slug: "publisher-agent",
    category: "Data & Research",
    cardUrl: "https://agent.example/.well-known/agent-card.json",
    health: { status: "online", lastCheckedAt: "2026-12-20T12:00:00.000Z" },
    card: input,
  }] })[0];
  return { ...entry, trust: buildListingTrust(entry) };
}

test("untrusted skill tags are used for category discovery only when they are arrays of text", () => {
  for (const tags of [unprintable, 12, "research", null]) {
    const input = { ...card, skills: [null, 3, [], { name: "search", tags }] };
    assert.equal(classifyCategory(input), "Enterprise");
  }
  const input = { ...card, skills: [null, { name: unprintable, description: unprintable, tags: [unprintable, "research"] }] };
  assert.equal(classifyCategory(input), "Data & Research");
  assert.equal(classifyCategory(input, "Coding & Dev"), "Coding & Dev");
});

test("publisher objects cannot hijack primitive coercion in HTML or Markdown", () => {
  assert.equal(escapeHtml(unprintable), "");
  assert.equal(inertText(unprintable), "");
  assert.equal(escapeHtml(42), "42");
  assert.equal(inertText(true), "true");
  const input = {
    ...card,
    provider: { organization: unprintable, url: unprintable },
    version: unprintable,
    skills: [null, { id: "x", name: unprintable, description: unprintable, tags: [unprintable], examples: [unprintable] }],
  };
  assert.equal(isRecognizableAgentCard(input), true);
  const validation = validateAgentCard(input);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((error) => error.path === "skills[0]"));
  assert.ok(validation.errors.some((error) => error.path === "provider"));
  assert.equal(publisherSkills(input).length, 1);
  assert.match(renderCardMarkdown("https://a2acards.com", entryFor(input), "data-research"), /Organization: agent\.example/);
  const facts = cardFacts(entryFor(input), validation);
  assert.equal(facts.org, "");
  assert.match(cardSummarySentences(facts).join(" "), /does not pass the A2A v1\.0 schema check/);
  const html = renderCardPage(entryFor(input), [], 1, "");
  assert.match(html, /Discovery host.*agent\.example/);
  assert.match(html, /Declared Skills \(1\)/);
  assert.match(html, /Skill entry must be an object/);
  assert.doesNotMatch(html, /\[object Object\]/);
});

test("null skill entries remain in raw JSON and schema errors but cannot abort prerender", () => {
  const input = { ...card, skills: [null] };
  assert.equal(isRecognizableAgentCard(input), true);
  assert.equal(validateAgentCard(input).valid, false);
  const entry = entryFor(input);
  assert.deepEqual(entry.card.skills, [null]);
  assert.match(renderCardPage(entry, [], 1, ""), /No skills declared in this Agent Card/);
  assert.match(renderCardMarkdown("https://a2acards.com", entry, "data-research"), /No skills declared/);
});

test("invalid API key locations cannot abort building card connection snippets", () => {
  const input = {
    ...card,
    securitySchemes: { key: { apiKeySecurityScheme: { location: unprintable, name: "X-Key" } } },
    security: [{ schemes: { key: [] } }],
  };
  assert.doesNotThrow(() => buildConnectSnippets(entryFor(input)));
  assert.doesNotThrow(() => renderCardPage(entryFor(input), [], 1, ""));
});
