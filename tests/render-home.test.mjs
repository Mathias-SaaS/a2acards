import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { pickFeaturedAgents, renderHome } from "../scripts/render-home.mjs";

const template = fs.readFileSync(new URL("../src/content/home.html", import.meta.url), "utf8");

function agent(slug, category, overrides = {}) {
  return {
    slug,
    name: `Agent ${slug}`,
    category,
    source: "crawled",
    v1Valid: true,
    health: { status: "online", latencyMs: 120 },
    bindings: ["JSONRPC"],
    skillCount: 2,
    ...overrides,
  };
}

test("pickFeaturedAgents takes reachable v1.0 agents round-robin across categories", () => {
  const entries = [
    agent("a1", "Coding & Dev"),
    agent("a2", "Coding & Dev"),
    agent("b1", "Data & Research"),
    agent("off", "Data & Research", { health: { status: "offline" } }),
    agent("old", "Enterprise", { v1Valid: false }),
    agent("cur", "Enterprise", { source: "curated" }),
    agent("Bad Slug", "Enterprise"),
  ];
  assert.deepEqual(
    pickFeaturedAgents(entries).map((entry) => entry.slug),
    ["a1", "b1", "a2"]
  );
  assert.equal(pickFeaturedAgents(entries, 1).length, 1);
});

test("renderHome fills every token and escapes publisher text", () => {
  const html = renderHome(template, {
    total: 334,
    stats: {
      v1Compliant: 173,
      online: 316,
      lastCrawledAt: "2026-12-13T21:42:53.982Z",
      byDeclaredBinding: { JSONRPC: 306, "HTTP+JSON": 25 },
      byCategory: { "Coding & Dev": 1 },
    },
    entries: [agent("x", "Coding & Dev", { name: "<script>alert(1)</script>" })],
    articles: [{ slug: "first-post", date: "2026-12-14", title: "A2A & agents" }],
    guides: [{ slug: "what-is-a2a", title: "What is A2A?" }],
  });
  assert.doesNotMatch(html, /\{\{[a-z0-9_]+\}\}/);
  assert.match(html, /334/);
  assert.match(html, /2026-12-13 21:42 UTC/);
  assert.match(html, /href="\/cards\/x\/"/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /A2A &amp; agents/);
  assert.match(html, /href="\/guides\/what-is-a2a\/"/);
  assert.match(html, /https:\/\/apps\.a2acards\.com\//);
  assert.match(html, /https:\/\/docshield\.a2acards\.com\/tool\//);
  assert.match(html, /https:\/\/safemethod\.a2acards\.com\/swms-templates\//);
  assert.doesNotMatch(html, /boxoutparge\.a2acards\.com/);
});

test("renderHome shows empty states without articles or agents", () => {
  const html = renderHome(template, { total: 0, stats: {}, entries: [] });
  assert.match(html, /No agents pass the checks yet/);
  assert.match(html, /\/news\/feed\.xml/);
});

test("the crawl panel counts measured discovery checks, not unchecked entries", () => {
  const html = renderHome(template, {
    total: 2,
    // stats.online counts the unchecked curated entry too; discovery.reachable does not.
    stats: { online: 2, discovery: { reachable: 1 } },
    entries: [agent("checked", "Coding & Dev"), agent("curated", "Coding & Dev", { source: "curated", health: undefined })],
  });
  const panel = html.match(/<dl class="home-stats">[\s\S]*?<\/dl>/)?.[0] ?? "";
  assert.match(panel, /reachable at discovery<\/dt><dd><!-- seo:volatile -->1<!-- \/seo:volatile -->/);
});

test("the wide agents table can be scrolled from the keyboard", () => {
  const wrapper = template.match(/<div class="home-table-wrap"[^>]*>/)?.[0] ?? "";
  assert.match(wrapper, /tabindex="0"/);
  assert.match(wrapper, /role="region"/);
  assert.match(wrapper, /aria-label="[^"]+"/);
  const css = fs.readFileSync(new URL("../src/home.css", import.meta.url), "utf8");
  assert.match(css, /\.home-table-wrap:focus-visible\s*\{[^}]*outline:/);
});
