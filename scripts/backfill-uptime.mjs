// One-off: rebuild registry/crawled/uptime.json from the crawl results that
// are already in git history (each daily crawl commits registry/crawled/cards.json).
//
// Every day it replays is a real crawl result: a listing counts as fetched only
// if that crawl recorded health.status "online" for it. Needs full git history
// for the last 30 days (`git fetch --depth=300 origin main` in a shallow clone).
//
// Usage: node scripts/backfill-uptime.mjs [--ref origin/main] [--dry-run]

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  addDays,
  normalizeHistory,
  recordCrawl,
  serializeHistory,
  UPTIME_WINDOW_DAYS,
  utcDay,
} from "../src/lib/uptime.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const relPath = "registry/crawled/cards.json";
const outPath = path.join(rootDir, "registry", "crawled", "uptime.json");

const args = process.argv.slice(2);
const refIndex = args.indexOf("--ref");
const ref = refIndex >= 0 ? args[refIndex + 1] : "HEAD";
const dryRun = args.includes("--dry-run");

function git(...gitArgs) {
  return execFileSync("git", gitArgs, { cwd: rootDir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** Crawl snapshots, oldest first, one per crawl run. */
export function snapshotsFromPayloads(payloads) {
  const byRun = new Map();
  for (const payload of payloads) {
    const crawledAt = payload?.lastCrawledAt;
    const date = utcDay(crawledAt);
    if (!date || !Array.isArray(payload.entries)) continue;
    const results = [];
    for (const entry of payload.entries) {
      // Only results recorded by this run; carried-over entries are skipped.
      if (!entry?.slug || entry.health?.lastCheckedAt !== crawledAt) continue;
      if (entry.health.status !== "online" && entry.health.status !== "unreachable") continue;
      results.push([entry.slug, entry.health.status === "online"]);
    }
    byRun.set(crawledAt, { crawledAt, date, results });
  }
  return [...byRun.values()].sort((a, b) => a.crawledAt.localeCompare(b.crawledAt));
}

export function replay(snapshots) {
  let history = normalizeHistory(null);
  for (const snap of snapshots) {
    history = recordCrawl(history, snap.date, snap.results);
  }
  return history;
}

function main() {
  const shas = git("log", "--format=%H", "--reverse", ref, "--", relPath).split("\n").filter(Boolean);
  const payloads = [];
  for (const sha of shas) {
    try {
      payloads.push(JSON.parse(git("show", `${sha}:${relPath}`)));
    } catch {
      // Commit deleted or broke the file; nothing to replay from it.
    }
  }
  const snapshots = snapshotsFromPayloads(payloads);
  if (snapshots.length === 0) {
    console.error("No crawl snapshots found in git history.");
    process.exit(1);
  }
  const last = snapshots[snapshots.length - 1].date;
  const firstInWindow = addDays(last, -(UPTIME_WINDOW_DAYS - 1));
  const history = replay(snapshots);
  const used = snapshots.filter((s) => s.date >= firstInWindow);
  console.log(
    `Replayed ${snapshots.length} crawls (${used.length} inside ${firstInWindow}..${last}); ${Object.keys(history.cards).length} listings.`
  );
  if (!dryRun) fs.writeFileSync(outPath, serializeHistory(history), "utf8");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
