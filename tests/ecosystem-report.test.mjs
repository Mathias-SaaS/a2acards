import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildReport, compareSnapshots, countRuleHits, loadReports, summarizeSnapshot } from "../scripts/ecosystem-report.mjs";
import { canonicalCardUrl, mergeRegistryEntries } from "../scripts/registry-entries.mjs";
import {
  bindingRows,
  keyFindings,
  percent,
  renderReportContent,
  renderReportMarkdown,
  renderSeriesChart,
  reportJsonLd,
  reportTitle,
  ruleRows,
} from "../scripts/report-render.mjs";

const ORIGIN = "https://a2acards.com";

function v1Card(name, extra = {}) {
  return {
    name,
    description: `${name} answers questions.`,
    version: "1.0.0",
    supportedInterfaces: [{ url: `https://${name.toLowerCase()}.example/a2a`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [{ id: "ask", name: "Ask", description: "Answer a question.", tags: ["qa"] }],
    ...extra,
  };
}

function legacyCard(name) {
  return {
    name,
    description: `${name} is an old card.`,
    version: "0.1.0",
    url: `https://${name.toLowerCase()}.example/a2a`,
    protocolVersion: "0.3.0",
    preferredTransport: "JSONRPC",
    capabilities: { streaming: true },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [{ id: "ask", name: "Ask", description: "Answer a question.", tags: ["qa"] }],
  };
}

function crawled(slug, card, health = { status: "online", latencyMs: 100, lastCheckedAt: "2026-12-01T00:00:00Z" }) {
  return { slug, category: "Coding & Dev", status: "verified", cardUrl: `https://${slug}.example/.well-known/agent-card.json`, card, health };
}

function snapshot(crawledAt, entries, commit = crawledAt.slice(0, 10).replace(/-/g, "")) {
  return { commit, crawledAt, entries: mergeRegistryEntries({ crawled: entries, now: crawledAt }) };
}

const start = snapshot("2026-12-01T06:00:00.000Z", [
  crawled("alpha", v1Card("Alpha")),
  crawled("beta", legacyCard("Beta")),
  crawled("gone", v1Card("Gone")),
]);
const end = snapshot("2026-12-02T06:00:00.000Z", [
  crawled("alpha", v1Card("Alpha")),
  crawled("beta", v1Card("Beta")),
  crawled("gamma", legacyCard("Gamma"), { status: "unreachable", lastCheckedAt: "2026-12-02T06:00:00Z" }),
  crawled("delta", v1Card("Delta", { capabilities: { streaming: true, pushNotifications: true } })),
]);

test("mergeRegistryEntries skips crawled duplicates of curated cards by slug or URL", () => {
  const curated = { slug: "mine", category: "Coding & Dev", status: "verified", cardUrl: "https://www.mine.example/.well-known/agent-card.json/", card: v1Card("Mine") };
  const entries = mergeRegistryEntries({
    curated: [curated],
    crawled: [
      crawled("mine", v1Card("Mine")),
      { ...crawled("copy", v1Card("Copy")), cardUrl: "https://mine.example/.well-known/agent-card.json" },
      crawled("other", legacyCard("Other")),
    ],
    now: "2026-12-01T00:00:00Z",
  });
  assert.deepEqual(entries.map((entry) => [entry.slug, entry.source]), [["mine", "curated"], ["other", "crawled"]]);
  assert.equal(entries[0].health.lastCheckedAt, "2026-12-01T00:00:00Z");
  assert.equal(entries[1].v1Valid, false);
  assert.equal(canonicalCardUrl("https://WWW.Example.com/a/"), "example.com/a");
});

test("summarizeSnapshot counts passes, versions, reachability and capabilities", () => {
  const summary = summarizeSnapshot(end.entries);
  assert.equal(summary.total, 4);
  assert.equal(summary.v1Pass, 3);
  assert.equal(summary.specVersions["1.0"], 3);
  assert.equal(summary.specVersions["0.3-legacy"], 1);
  assert.deepEqual(summary.discovery, { measured: 4, reachable: 3, unreachable: 1, medianLatencyMs: 100, timedReachable: 3 });
  assert.equal(summary.capabilities.streaming, 2);
  assert.equal(summary.capabilities.pushNotifications, 1);
  assert.equal(summary.declaredBindings.JSONRPC, 4);
  assert.deepEqual(summary.categories, { "Coding & Dev": 4 });
});

test("countRuleHits counts each rule once per card and skips MCP-only listings", () => {
  const entries = [
    ...end.entries,
    { slug: "mcp", mcpUrl: "https://mcp.example/mcp", card: legacyCard("Mcp") },
  ];
  const { checked, rules } = countRuleHits(entries);
  assert.equal(checked, 4);
  assert.equal(rules["legacy-top-level-url"], 1);
  assert.equal(rules["interfaces-required"], 1);
});

test("compareSnapshots finds added, removed and newly passing cards", () => {
  const changes = compareSnapshots(start.entries, end.entries);
  assert.equal(changes.added, 2);
  assert.equal(changes.addedPassing, 1);
  assert.equal(changes.removed, 1);
  assert.deepEqual(changes.newlyPassing, [{ slug: "beta", name: "Beta" }]);
  assert.deepEqual(changes.stoppedPassing, []);
});

function sampleReport(overrides = {}) {
  return buildReport({
    id: "2026-12",
    published: "2026-12-03",
    snapshots: [start, end],
    command: "npm run report:ecosystem -- --month 2026-12 --until 2026-12-02 --published 2026-12-03",
    repository: "https://github.com/stliu/a2acards",
    ...overrides,
  });
}

test("buildReport is deterministic and records its period and sources", () => {
  const report = sampleReport();
  assert.deepEqual(report, sampleReport());
  assert.equal(report.period.crawls, 2);
  assert.equal(report.period.from, start.crawledAt);
  assert.equal(report.comparison.kind, "first-crawl-in-period");
  assert.equal(report.source.lastCommit, end.commit);
  assert.deepEqual(report.series.map((point) => [point.total, point.v1Pass, point.reachable]), [[3, 2, 3], [4, 3, 3]]);
  assert.equal("generatedAt" in report, false);

  const later = buildReport({ ...sampleReport(), id: "2027-01", published: "2027-01-02", snapshots: [end], baseline: start, command: "x", repository: "y" });
  assert.equal(later.comparison.kind, "previous-report");
  assert.equal(later.start.total, 3);
  assert.throws(() => sampleReport({ id: "2026-13" }), /YYYY-MM/);
  assert.throws(() => sampleReport({ snapshots: [] }), /at least one crawl/);
});

test("loadReports checks file names and returns newest first", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reports-"));
  const report = sampleReport();
  fs.writeFileSync(path.join(dir, "2026-12.json"), JSON.stringify(report));
  fs.writeFileSync(path.join(dir, "2027-01.json"), JSON.stringify({ ...report, id: "2027-01" }));
  assert.deepEqual(loadReports(dir).map((r) => r.id), ["2027-01", "2026-12"]);
  fs.writeFileSync(path.join(dir, "2027-02.json"), JSON.stringify(report));
  assert.throws(() => loadReports(dir), /file name must be 2026-12\.json/);
});

test("report text uses the report's own figures", () => {
  const report = sampleReport();
  assert.equal(reportTitle(report), "A2A ecosystem report: December 2026");
  assert.equal(percent(1, 3), "33.3%");
  const findings = keyFindings(report).map((parts) => parts.map((part) => (typeof part === "string" ? part : part.text)).join(""));
  assert.match(findings[0], /indexed 4 Agent Cards on Dec 2, 2026, up from 3 on Dec 1, 2026\. 2 cards were added and 1 dropped out/);
  assert.match(findings[1], /^3 cards \(75\.0%\) pass the A2A v1\.0 schema check, up from 2 \(66\.7%\)/);
  assert.ok(findings.some((text) => /3 of 4 crawled discovery URLs \(75\.0%\) returned an Agent Card, and 1 failed/.test(text)));
  assert.deepEqual(ruleRows(report).find((rule) => rule.id === "interfaces-required"), {
    id: "interfaces-required",
    title: "supportedInterfaces is required",
    level: "Error",
    cards: 1,
    share: "25.0%",
    change: "0",
  });
  assert.deepEqual(bindingRows(report).map((row) => row.name), ["JSONRPC", "GRPC", "HTTP+JSON"]);
});

test("report page, Markdown and JSON-LD render and escape names", () => {
  const report = sampleReport();
  report.changes.newlyPassing = [{ slug: "beta", name: "<b>Beta</b>" }];
  const html = renderReportContent(report, { origin: ORIGIN, knownSlugs: new Set(["beta"]) });
  assert.match(html, /<h1[^>]*>A2A ecosystem report: December 2026<\/h1>/);
  assert.match(html, /href="\/cards\/beta\/">&lt;b&gt;Beta&lt;\/b&gt;<\/a>/);
  assert.match(html, /href="\/validator\/rules\/interfaces-required\/"/);
  assert.match(html, /href="\/reports\/2026-12\.json"/);
  assert.doesNotMatch(html, /<b>Beta/);

  const markdown = renderReportMarkdown(ORIGIN, report);
  assert.match(markdown, /^# A2A ecosystem report: December 2026\n/);
  assert.match(markdown, /\| Indexed Agent Cards \| 3 \| 4 \| \+1 \|/);
  assert.match(markdown, /\[A2A v1\.0 schema check\]\(https:\/\/a2acards\.com\/validator\/\)/);

  const jsonLd = reportJsonLd(ORIGIN, report);
  assert.equal(jsonLd["@graph"][0]["@type"], "Report");
  assert.equal(jsonLd["@graph"][1].distribution[0].contentUrl, "https://a2acards.com/reports/2026-12.json");
});

test("report Markdown tables escape backslashes before pipes and flatten newlines", () => {
  const report = sampleReport();
  report.end.declaredBindings = { "a\\|b\\end\nnext": 2 };
  const markdown = renderReportMarkdown(ORIGIN, report);
  assert.match(markdown, /\| `a\\\\\\\|b\\\\end next` \|/);
});

test("series chart labels every line and handles a single crawl", () => {
  const svg = renderSeriesChart(sampleReport().series);
  assert.equal((svg.match(/<polyline /g) ?? []).length, 3);
  assert.match(svg, /Indexed cards/);
  assert.match(svg, /<title>Dec 2, 2026: 4 indexed, 3 reachable, 3 pass v1\.0<\/title>/);
  assert.doesNotMatch(renderSeriesChart(sampleReport().series.slice(0, 1)), /NaN/);
});

test("committed reports load and match their schema", () => {
  for (const report of loadReports()) {
    assert.equal(report.series.at(-1).crawledAt, report.period.to, report.id);
    assert.equal(report.series.at(-1).total, report.end.total, report.id);
    assert.equal(report.series.at(-1).v1Pass, report.end.v1Pass, report.id);
  }
});
