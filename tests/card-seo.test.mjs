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
    supportedInterfaces: [
      { url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
      { url: "https://rpc.example/rest", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
    ],
  },
};
const validation = { valid: true, errors: [], warnings: [], detectedVersion: "1.0" };

test("security scheme labels cover v1.0 and v0.3 shapes", () => {
  assert.deepEqual(securitySchemeLabels(entry.card), ["HTTP Bearer token", "OAuth 2.0"]);
  assert.deepEqual(securitySchemeLabels({}), []);
});

test("card summary states only facts from the card", () => {
  const text = cardSummarySentences(cardFacts(entry, validation)).join(" ");
  assert.match(text, /^Release Notes Agent is an A2A agent that declares 4 skills, including Summarize, Compare, and Diff\. The card names Example Inc\. as its declared publisher\./);
  assert.doesNotMatch(text, /published by/);
  assert.match(text, /The card advertises JSONRPC \(A2A 1\.0\) and HTTP\+JSON \(A2A 1\.0\)\./);
  assert.match(text, /This summary comes from the publisher's declarations in the card; the checks shown on this page cover the discovery URL and the A2A v1\.0 schema\.$/);
  assert.doesNotMatch(text, /can connect/);
  assert.match(text, /supports streaming\./);
  assert.match(text, /Declared authentication: HTTP Bearer token and OAuth 2\.0\./);
  assert.match(text, /passes the A2A v1\.0 schema check\./);
});

test("card meta and JSON-LD", () => {
  const facts = cardFacts(entry, validation);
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

test("mixed-version interfaces keep each binding with its own versions and flag undeclared values", () => {
  const mixed = {
    slug: "mixed",
    source: "crawled",
    health: { status: "unreachable", lastCheckedAt: "2026-12-14T00:00:00.000Z" },
    card: {
      name: "Mixed Agent",
      supportedInterfaces: [
        { url: "https://m.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "0.3" },
        { url: "https://m.example/a2a/v1", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
        { url: "https://m.example/rest", protocolBinding: "HTTP+JSON", protocolVersion: "1.0" },
        { url: "https://m.example/other" },
      ],
      skills: [{ id: "one", name: "Search" }],
    },
  };
  const facts = cardFacts(mixed, null);
  const text = cardSummarySentences(facts).join(" ");
  assert.match(
    text,
    /advertises JSONRPC \(A2A 0\.3 and 1\.0\), HTTP\+JSON \(A2A 1\.0\), and an interface with no declared binding \(no declared protocol version\)\./
  );
  assert.doesNotMatch(text, /HTTP\+JSON \(A2A 0\.3/);
  assert.doesNotMatch(text, /can connect/);

  const legacy = cardFacts({ slug: "legacy", card: { name: "Legacy", url: "https://l.example/a2a", skills: [] } }, null);
  assert.match(cardSummarySentences(legacy).join(" "), /advertises an interface with no declared binding \(no declared protocol version\)/);
});

test("skill count counts every declared skill even when names repeat", () => {
  const dup = {
    slug: "dup",
    card: {
      name: "Dup Agent",
      supportedInterfaces: [{ url: "https://d.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
      skills: [
        { id: "search-web", name: "Search" },
        { id: "search-docs", name: "Search" },
      ],
    },
  };
  const facts = cardFacts(dup, null);
  assert.equal(facts.skillCount, 2);
  assert.deepEqual(facts.skillNames, ["Search"]);
  assert.match(cardSummarySentences(facts).join(" "), /declares 2 skills, including Search\./);
  assert.match(cardMeta(facts, "Finds things.").description, /2 skills/);
});
