import fs from "node:fs";
import path from "node:path";
import { validateAgentCard } from "../src/lib/a2a-validator.js";
import { VALIDATOR_RULES } from "../src/lib/validator-rules.js";
import { summarizeDeclaredBindings, summarizeDiscovery } from "./stats-report.mjs";

// Monthly A2A ecosystem reports.
//
// scripts/generate-ecosystem-report.mjs reads the daily crawl snapshots kept in
// git history, turns each into merged registry entries, and calls buildReport()
// here. The result is committed as src/content/reports/<YYYY-MM>.json, and the
// site build renders it (scripts/report-render.mjs). Every figure on a report
// page comes from that JSON file.

export const REPORTS_DIR = path.resolve(import.meta.dirname, "..", "src", "content", "reports");
export const REPORT_SCHEMA_VERSION = 1;
export const REPORT_ID_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const RULE_SEVERITY = new Map(VALIDATOR_RULES.map((rule) => [rule.id, rule.severity]));
const SPEC_VERSIONS = ["1.0", "mixed", "0.3-legacy", "unknown"];

function countBy(items, keyOf) {
  const counts = Object.create(null);
  for (const item of items) {
    const key = keyOf(item);
    if (key === undefined || key === null || key === "") continue;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return sortCounts(counts);
}

/** Plain object with keys sorted by count (high to low), then name, so output is stable. */
function sortCounts(counts) {
  return Object.fromEntries(
    Object.entries(counts).sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b))
  );
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function reachableLatencies(entries) {
  return entries.flatMap((entry) => {
    const health = entry.health;
    return entry.source === "crawled" &&
      health?.status === "online" &&
      Number.isFinite(health.latencyMs) &&
      health.latencyMs >= 0
      ? [health.latencyMs]
      : [];
  });
}

/**
 * Validator rules hit by at least one card, counted once per card.
 * MCP-only listings are left out, as on /validator/rules/.
 */
export function countRuleHits(entries) {
  const counts = Object.create(null);
  let checked = 0;
  for (const entry of entries) {
    if (entry.mcpUrl || !entry.card) continue;
    checked += 1;
    const result = validateAgentCard(entry.card);
    const seen = new Set();
    for (const issue of [...result.errors, ...result.warnings]) {
      if (!issue.rule || seen.has(issue.rule)) continue;
      seen.add(issue.rule);
      counts[issue.rule] = (counts[issue.rule] ?? 0) + 1;
    }
  }
  return { checked, rules: sortCounts(counts) };
}

/**
 * Figures for one crawl snapshot.
 * @param {object[]} entries merged entries from mergeRegistryEntries()
 */
export function summarizeSnapshot(entries) {
  const discovery = summarizeDiscovery(entries);
  const { checked, rules } = countRuleHits(entries);
  const specVersions = Object.fromEntries(SPEC_VERSIONS.map((version) => [version, 0]));
  for (const entry of entries) {
    const version = SPEC_VERSIONS.includes(entry.specVersion) ? entry.specVersion : "unknown";
    specVersions[version] += 1;
  }
  const latencies = reachableLatencies(entries);
  return {
    total: entries.length,
    curated: entries.filter((entry) => entry.source === "curated").length,
    crawled: entries.filter((entry) => entry.source === "crawled").length,
    mcpOnly: entries.filter((entry) => entry.mcpUrl).length,
    checkedBySchema: checked,
    v1Pass: entries.filter((entry) => entry.v1Valid).length,
    // Cards that pass v1.0 but still carry v0.3 fields such as top-level url.
    v1PassWithLegacyFields: entries.filter((entry) => entry.v1Valid && entry.specVersion === "mixed").length,
    specVersions,
    discovery: {
      measured: discovery.sampleSize,
      reachable: discovery.reachable,
      unreachable: discovery.unreachable,
      medianLatencyMs: median(latencies),
      timedReachable: latencies.length,
    },
    declaredBindings: sortCounts(summarizeDeclaredBindings(entries)),
    categories: countBy(entries, (entry) => entry.category),
    capabilities: {
      streaming: entries.filter((entry) => !entry.mcpUrl && Boolean(entry.card?.capabilities?.streaming)).length,
      pushNotifications: entries.filter((entry) => !entry.mcpUrl && Boolean(entry.card?.capabilities?.pushNotifications)).length,
      securitySchemes: entries.filter((entry) =>
        entry.card?.securitySchemes && typeof entry.card.securitySchemes === "object" &&
        Object.keys(entry.card.securitySchemes).length > 0
      ).length,
      signed: entries.filter((entry) => entry.signed).length,
    },
    rules,
  };
}

function cardRef(entry) {
  return { slug: entry.slug, name: String(entry.card?.name ?? entry.slug) };
}

function byName(a, b) {
  return a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug);
}

/** Cards that appeared, left, or changed their v1.0 result between two snapshots (matched by slug). */
export function compareSnapshots(startEntries, endEntries) {
  const start = new Map(startEntries.map((entry) => [entry.slug, entry]));
  const end = new Map(endEntries.map((entry) => [entry.slug, entry]));
  const added = endEntries.filter((entry) => !start.has(entry.slug));
  const removed = startEntries.filter((entry) => !end.has(entry.slug));
  const kept = endEntries.filter((entry) => start.has(entry.slug));
  return {
    added: added.length,
    addedPassing: added.filter((entry) => entry.v1Valid).length,
    removed: removed.length,
    newlyPassing: kept.filter((entry) => entry.v1Valid && !start.get(entry.slug).v1Valid).map(cardRef).sort(byName),
    stoppedPassing: kept.filter((entry) => !entry.v1Valid && start.get(entry.slug).v1Valid).map(cardRef).sort(byName),
  };
}

function seriesPoint(snapshot, entries) {
  const discovery = summarizeDiscovery(entries);
  return {
    crawledAt: snapshot.crawledAt,
    commit: snapshot.commit,
    total: entries.length,
    v1Pass: entries.filter((entry) => entry.v1Valid).length,
    reachable: discovery.reachable,
    unreachable: discovery.unreachable,
  };
}

/**
 * @param {object} input
 * @param {string} input.id report month, YYYY-MM
 * @param {string} input.published publication date, YYYY-MM-DD
 * @param {{commit: string, crawledAt: string, entries: object[]}[]} input.snapshots crawls in the period, oldest first
 * @param {{commit: string, crawledAt: string, entries: object[]}} [input.baseline] last crawl of the previous report
 * @param {string} input.command the command that produced the report
 */
export function buildReport({ id, published, snapshots, baseline, command, repository }) {
  if (!REPORT_ID_PATTERN.test(id)) throw new Error(`Report id must be YYYY-MM, got ${id}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(published)) throw new Error(`published must be YYYY-MM-DD, got ${published}`);
  if (!snapshots.length) throw new Error("A report needs at least one crawl snapshot in its period.");

  const first = snapshots[0];
  const last = snapshots.at(-1);
  const start = baseline ?? first;
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    id,
    published,
    period: {
      from: first.crawledAt,
      to: last.crawledAt,
      crawls: snapshots.length,
    },
    comparison: {
      kind: baseline ? "previous-report" : "first-crawl-in-period",
      crawledAt: start.crawledAt,
      commit: start.commit,
    },
    source: {
      repository,
      path: "registry/crawled/cards.json",
      firstCommit: first.commit,
      lastCommit: last.commit,
      command,
    },
    start: summarizeSnapshot(start.entries),
    end: summarizeSnapshot(last.entries),
    changes: compareSnapshots(start.entries, last.entries),
    series: snapshots.map((snapshot) => seriesPoint(snapshot, snapshot.entries)),
  };
}

/** Rule severity from the current rule catalog, or "warning" for an id the catalog no longer has. */
export function ruleSeverity(id) {
  return RULE_SEVERITY.get(id) ?? "warning";
}

function checkReport(report, file) {
  const problems = [];
  if (report.schemaVersion !== REPORT_SCHEMA_VERSION) problems.push(`schemaVersion must be ${REPORT_SCHEMA_VERSION}`);
  if (!REPORT_ID_PATTERN.test(report.id ?? "")) problems.push("id must be YYYY-MM");
  if (`${report.id}.json` !== file) problems.push(`file name must be ${report.id}.json`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(report.published ?? "")) problems.push("published must be YYYY-MM-DD");
  if (!Array.isArray(report.series) || report.series.length === 0) problems.push("series must list the period's crawls");
  else if (report.series.length !== report.period?.crawls) problems.push("period.crawls must match series length");
  if (!report.start || !report.end || !report.changes) problems.push("start, end and changes are required");
  if (problems.length) throw new Error(`${file}: ${problems.join("; ")}`);
  return report;
}

/** Committed reports, newest first. */
export function loadReports(dir = REPORTS_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => checkReport(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")), file))
    .sort((a, b) => b.id.localeCompare(a.id));
}
