import assert from "node:assert/strict";
import test from "node:test";
import { cardFacts, cardJsonLd, cardMeta, cardSummarySentences, securitySchemeLabels } from "../scripts/card-seo.mjs";

const entry = {
  slug: "release-notes",
  category: "Coding & Dev",
  card: {
    name: "Release Notes Agent",
    description: "Summarizes public software releases.",
    version: "1.2.0",
    provider: { organization: "Example Inc.", url: "https://example.com" },
    capabilities: { streaming: true },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/markdown"],
    securitySchemes: {
      bearer: { httpAuthSecurityScheme: { scheme: "Bearer" } },
      legacy: { type: "oauth2", flows: {} },
    },
    skills: [
      { id: "a", name: "Summarize", tags: ["release", "github"] },
      { id: "b", name: "Compare", tags: ["Release"] },
      { id: "c", name: "Diff", tags: [] },
      { id: "d", name: "Notify", tags: ["slack"] },
    ],
  },
};
const interfaces = [
  { protocolBinding: "JSONRPC", protocolVersion: "1.0" },
  { protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
];
const validation = { valid: true, errors: [], warnings: [], detectedVersion: "1.0" };

test("security scheme labels cover v1.0 and v0.3 shapes", () => {
  assert.deepEqual(securitySchemeLabels(entry.card), ["HTTP Bearer token", "OAuth 2.0"]);
  assert.deepEqual(securitySchemeLabels({}), []);
});

test("card summary states only facts from the card", () => {
  const text = cardSummarySentences(cardFacts(entry, interfaces, validation)).join(" ");
  assert.match(text, /^Release Notes Agent is an A2A agent published by Example Inc\. that declares 4 skills \(Summarize, Compare, Diff, and 1 more\)\./);
  assert.match(text, /connect over JSONRPC and HTTP\+JSON for A2A 1\.0\./);
  assert.match(text, /supports streaming\./);
  assert.match(text, /Declared authentication: HTTP Bearer token and OAuth 2\.0\./);
  assert.match(text, /passes the A2A v1\.0 schema check\.$/);
});

test("card meta and JSON-LD", () => {
  const facts = cardFacts(entry, interfaces, validation);
  const { title, description } = cardMeta(facts, entry.card.description);
  assert.equal(title, "Release Notes Agent: A2A Agent Card | a2acards.com");
  assert.equal(description, "Summarizes public software releases. 4 skills · JSONRPC, HTTP+JSON · A2A v1.0 valid.");

  const canonicalUrl = "https://a2acards.com/cards/release-notes/";
  const ld = cardJsonLd({
    entry,
    facts,
    canonicalUrl,
    title,
    description,
    categoryName: entry.category,
    categoryUrl: "https://a2acards.com/categories/coding/",
    providerUrl: "https://example.com",
    orgName: "Example Inc.",
  });
  const types = ld["@graph"].map((node) => node["@type"]);
  assert.deepEqual(types, ["WebPage", "SoftwareApplication", "BreadcrumbList"]);
  const app = ld["@graph"][1];
  assert.deepEqual(app.featureList, ["Summarize", "Compare", "Diff", "Notify"]);
  assert.equal(app.keywords, "release, github, slack");
  assert.equal(ld["@graph"][2].itemListElement.at(-1).item, canonicalUrl);
});
