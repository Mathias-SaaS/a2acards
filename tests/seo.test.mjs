import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getChangedSeoUrls, readSeoIndex, SITE_ORIGIN, writeSeoIndex } from "../scripts/seo-index.mjs";
import { summarizeDeclaredBindings, summarizeDiscovery } from "../scripts/stats-report.mjs";

test("SEO dates and notifications ignore discovery timing but include changed and removed pages", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a2acards-seo-"));
  const previousPath = path.join(dir, "previous.json");
  const manifestPath = path.join(dir, "current.json");
  const originalBaseline = process.env.SEO_PREVIOUS_INDEX;
  process.env.SEO_PREVIOUS_INDEX = previousPath;
  t.after(() => {
    if (originalBaseline === undefined) delete process.env.SEO_PREVIOUS_INDEX;
    else process.env.SEO_PREVIOUS_INDEX = originalBaseline;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function writePage(route, content, latency, style = "original") {
    const pageDir = path.join(dir, route);
    fs.mkdirSync(pageDir, { recursive: true });
    fs.writeFileSync(path.join(pageDir, "index.html"),
      `<title>${route}</title><main class="${style}"><h1>${content}</h1><!-- seo:volatile -->${latency} ms<!-- /seo:volatile --></main>`);
  }

  const unchanged = `${SITE_ORIGIN}/unchanged/`;
  const undated = `${SITE_ORIGIN}/undated/`;
  const changed = `${SITE_ORIGIN}/changed/`;
  const removed = `${SITE_ORIGIN}/removed/`;
  const added = `${SITE_ORIGIN}/added/`;
  writePage("unchanged", "Agent card", 42);
  writePage("changed", "A2A v0.3", 42);
  writePage("removed", "Archived card", 42);
  writePage("undated", "Guide", 42);
  writeSeoIndex({ distDir: dir, manifestPath, urls: [unchanged, undated, changed, removed] });

  const previous = readSeoIndex(manifestPath);
  assert.equal(previous.pages[unchanged].lastmod, undefined);
  previous.pages[unchanged].lastmod = "2026-01-01";
  previous.notifiedPages = previous.pages;
  fs.writeFileSync(previousPath, JSON.stringify(previous));

  writePage("unchanged", "Agent card", 58, "restyled");
  writePage("changed", "A2A v1.0", 42);
  writePage("added", "New card", 42);
  writeSeoIndex({ distDir: dir, manifestPath, urls: [unchanged, undated, changed, added] });

  const current = readSeoIndex(manifestPath);
  assert.equal(current.pages[unchanged].lastmod, "2026-01-01");
  // Unchanged but never dated (first seen on a cache miss): the last real update is unknown,
  // so it stays undated instead of taking this deploy's date.
  assert.equal(current.pages[undated].lastmod, undefined);
  assert.match(fs.readFileSync(path.join(dir, "sitemap.xml"), "utf8"), /<loc>[^<]*\/undated\/<\/loc>\s*<\/url>/);
  assert.match(current.pages[changed].lastmod, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(current.pages[added].lastmod, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(getChangedSeoUrls(current), [added, changed, removed]);

  // Deployment succeeded on an earlier day, while the notification was still pending.
  current.pages[changed].lastmod = "2026-02-01";
  fs.writeFileSync(previousPath, JSON.stringify(current));
  writeSeoIndex({ distDir: dir, manifestPath, urls: [unchanged, undated, changed, added] });
  const retried = readSeoIndex(manifestPath);
  assert.equal(retried.pages[changed].lastmod, "2026-02-01");
  assert.equal(retried.pages[undated].lastmod, undefined, "an unchanged undated page stays undated across builds");

  // Once its content changes, the page gets a date.
  fs.writeFileSync(previousPath, JSON.stringify(retried));
  writePage("undated", "Guide, revised", 42);
  writeSeoIndex({ distDir: dir, manifestPath, urls: [unchanged, undated, changed, added] });
  assert.match(readSeoIndex(manifestPath).pages[undated].lastmod, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(getChangedSeoUrls(retried), [added, changed, removed]);
});

test("discovery report counts observed results without counting curated defaults", () => {
  const firstCheckedAt = "2026-01-01T10:00:00.000Z";
  const lastCheckedAt = "2026-01-01T10:01:00.000Z";
  assert.deepEqual(summarizeDiscovery([
    { source: "curated", health: { status: "online", lastCheckedAt } },
    { source: "crawled", health: { status: "online", lastCheckedAt: firstCheckedAt, latencyMs: 42 } },
    { source: "crawled", health: { status: "unreachable", lastCheckedAt } },
    { source: "crawled", health: { status: "online", lastCheckedAt: "invalid" } },
  ]), { sampleSize: 2, reachable: 1, unreachable: 1, timedReachable: 1, firstCheckedAt, lastCheckedAt });
});

test("A2A binding totals exclude MCP-only discovery listings", () => {
  const card = {
    supportedInterfaces: [{ protocolBinding: "JSONRPC", url: "https://agent.example.com/rpc" }],
  };
  assert.equal(summarizeDeclaredBindings([
    { card },
    { card, mcpUrl: "https://agent.example.com/mcp" },
  ]).JSONRPC, 1);
});
