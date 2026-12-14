import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays,
  describeUptime,
  formatUptimePercent,
  normalizeHistory,
  recordCrawl,
  serializeHistory,
  summarizeUptime,
  UPTIME_MIN_CHECKS,
  UPTIME_WINDOW_DAYS,
  utcDay,
} from "../src/lib/uptime.js";
import { replay, snapshotsFromPayloads } from "../scripts/backfill-uptime.mjs";
import { renderUptimeSection } from "../scripts/uptime-html.mjs";
import { renderCardMarkdown } from "../scripts/agent-access.mjs";

const W = UPTIME_WINDOW_DAYS;
const dots = (n) => ".".repeat(n);

function crawlDays(start, results) {
  // results: array of per-day maps { slug: true|false }, one crawl per day.
  let history = normalizeHistory(null);
  results.forEach((day, i) => {
    history = recordCrawl(history, addDays(start, i), Object.entries(day));
  });
  return history;
}

test("first crawl starts every row with one result on the right", () => {
  const h = recordCrawl(normalizeHistory(null), "2026-12-14", [["a", true], ["b", false]]);
  assert.equal(h.endDate, "2026-12-14");
  assert.equal(h.cards.a, dots(W - 1) + "1");
  assert.equal(h.cards.b, dots(W - 1) + "0");
  assert.equal(h.cards.a.length, W);
});

test("later crawls shift rows by the days that passed and mark missed days as not checked", () => {
  let h = recordCrawl(normalizeHistory(null), "2026-12-10", [["a", true]]);
  h = recordCrawl(h, "2026-12-13", [["a", false]]);
  assert.equal(h.endDate, "2026-12-13");
  assert.equal(h.cards.a, dots(W - 4) + "1..0");
});

test("a second crawl on the same UTC day replaces that day's result", () => {
  let h = recordCrawl(normalizeHistory(null), "2026-12-14", [["a", false]]);
  h = recordCrawl(h, "2026-12-14", [["a", true]]);
  assert.equal(h.cards.a, dots(W - 1) + "1");
});

test("listings the crawl no longer keeps drop out, new ones start empty", () => {
  let h = recordCrawl(normalizeHistory(null), "2026-12-13", [["old", true], ["kept", true]]);
  h = recordCrawl(h, "2026-12-14", [["kept", true], ["new", true]]);
  assert.deepEqual(Object.keys(h.cards), ["kept", "new"]);
  assert.equal(h.cards.kept, dots(W - 2) + "11");
  assert.equal(h.cards.new, dots(W - 1) + "1");
});

test("a gap longer than the window clears old results", () => {
  let h = recordCrawl(normalizeHistory(null), "2026-10-01", [["a", true]]);
  h = recordCrawl(h, "2026-12-14", [["a", false]]);
  assert.equal(h.cards.a, dots(W - 1) + "0");
});

test("a crawl dated before endDate fills its own day and does not move the window", () => {
  let h = recordCrawl(normalizeHistory(null), "2026-12-14", [["a", true]]);
  h = recordCrawl(h, "2026-12-12", [["a", false]]);
  assert.equal(h.endDate, "2026-12-14");
  assert.equal(h.cards.a, dots(W - 3) + "0.1");
});

test("normalizeHistory drops malformed rows and files instead of repairing them", () => {
  const good = dots(W - 1) + "1";
  const h = normalizeHistory({
    schemaVersion: 1,
    windowDays: W,
    endDate: "2026-12-14",
    cards: { ok: good, short: "111", odd: dots(W - 1) + "x", num: 5 },
  });
  assert.deepEqual(h.cards, { ok: good });
  assert.deepEqual(normalizeHistory({ ...h, schemaVersion: 2 }).cards, {});
  assert.deepEqual(normalizeHistory({ ...h, windowDays: 7 }).cards, {});
  assert.deepEqual(normalizeHistory({ ...h, endDate: "2026-02-31" }).cards, {});
  assert.deepEqual(normalizeHistory("nope").cards, {});
});

test("serialized history round-trips", () => {
  const h = crawlDays("2026-12-01", [{ a: true, b: false }, { a: true, b: true }]);
  assert.deepEqual(normalizeHistory(JSON.parse(serializeHistory(h))), h);
});

test("no percentage until there are enough checked days", () => {
  const few = crawlDays("2026-12-01", Array.from({ length: UPTIME_MIN_CHECKS - 1 }, () => ({ a: true })));
  const s = summarizeUptime(few, "a");
  assert.equal(s.checks, UPTIME_MIN_CHECKS - 1);
  assert.equal(s.percent, null);
  assert.match(describeUptime(s), /^Not enough data yet: 6 daily checks so far\. Uptime shows after 7\.$/);
  assert.equal(summarizeUptime(few, "missing"), null);
  assert.equal(describeUptime(null), "Not tracked yet.");
});

test("uptime counts only checked days", () => {
  const days = [];
  for (let i = 0; i < 28; i++) days.push({ a: i !== 5 });
  // No crawl on 2026-12-13.
  let h = crawlDays("2026-11-15", days);
  h = recordCrawl(h, "2026-12-14", [["a", true]]);
  const s = summarizeUptime(h, "a");
  assert.equal(s.checks, 29);
  assert.equal(s.reachable, 28);
  assert.equal(s.percent, 96.6);
  assert.equal(s.startDate, "2026-11-15");
  assert.equal(s.endDate, "2026-12-14");
  assert.equal(formatUptimePercent(s.percent), "96.6%");
  assert.equal(formatUptimePercent(100), "100%");
  assert.equal(
    describeUptime(s),
    "96.6%: the Agent Card was fetched on 28 of 29 daily checks from 2026-11-15 to 2026-12-14 (UTC)."
  );
});

test("utcDay and addDays use UTC calendar days", () => {
  assert.equal(utcDay("2026-12-13T23:59:59-08:00"), "2026-12-14");
  assert.equal(utcDay("not a date"), null);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("backfill replays only results each crawl recorded", () => {
  const run = (at, entries) => ({ lastCrawledAt: at, entries });
  const online = (slug, at) => ({ slug, health: { status: "online", lastCheckedAt: at } });
  const down = (slug, at) => ({ slug, health: { status: "unreachable", lastCheckedAt: at } });
  const t1 = "2026-12-12T20:00:00.000Z";
  const t2 = "2026-12-13T21:00:00.000Z";
  const snapshots = snapshotsFromPayloads([
    run(t1, [online("a", t1), down("b", t1)]),
    // A non-crawl commit that rewrote the same crawl run's file.
    run(t1, [online("a", t1), down("b", t1)]),
    // "c" carries an older check time, so this run did not check it.
    run(t2, [down("a", t2), online("b", t2), online("c", t1)]),
    { not: "a crawl" },
  ]);
  assert.equal(snapshots.length, 2);
  const h = replay(snapshots);
  assert.equal(h.endDate, "2026-12-13");
  assert.deepEqual(h.cards, { a: dots(W - 2) + "10", b: dots(W - 2) + "01" });
});

const crawledEntry = (uptime) => ({ slug: "x", source: "crawled", ...(uptime ? { uptime } : {}) });

test("card page section shows a 30-day strip and keeps changing numbers volatile", () => {
  const h = crawlDays("2026-11-15", Array.from({ length: 30 }, (_, i) => ({ x: i !== 29 })));
  const html = renderUptimeSection(crawledEntry(summarizeUptime(h, "x")));
  assert.match(html, /id="uptime"/);
  assert.equal((html.match(/title="2026-\d\d-\d\d: /g) || []).length, 30);
  assert.match(html, /title="2026-12-14: fetch failed"/);
  assert.match(html, /<!-- seo:volatile --><span[^>]*>96\.7%<\/span><!-- \/seo:volatile -->/);
  assert.match(html, /29 fetched, 1 failed, 0 not checked/);
  assert.match(html, /Nov 15<\/span><span>Dec 14 \(UTC\)/);
  assert.match(html, /does not call the agent's own endpoints/);
  // Every number that moves daily sits inside a volatile block.
  const stable = html.replace(/<!-- seo:volatile -->[\s\S]*?<!-- \/seo:volatile -->/g, "");
  assert.doesNotMatch(stable, /\d+(\.\d)?%|title="2026/);
});

test("card page section never shows a made-up percentage", () => {
  const h = crawlDays("2026-12-12", [{ x: true }, { x: true }, { x: true }]);
  const html = renderUptimeSection(crawledEntry(summarizeUptime(h, "x")));
  assert.match(html, /Not enough data yet/);
  assert.doesNotMatch(html, /\d%/);
  assert.match(renderUptimeSection(crawledEntry(null)), /Not tracked yet/);
  assert.equal(renderUptimeSection({ slug: "a2acards-registry", source: "curated" }), "");
});

test("card Markdown states uptime for crawled listings only", () => {
  const base = {
    slug: "m",
    category: "Coding & Dev",
    cardUrl: "https://m.example/.well-known/agent-card.json",
    specVersion: "1.0",
    v1Valid: true,
    health: { status: "online", lastCheckedAt: "2026-12-14T00:00:00Z" },
    trust: {},
    card: { name: "M", description: "d", supportedInterfaces: [] },
  };
  const h = crawlDays("2026-12-01", Array.from({ length: 10 }, () => ({ m: true })));
  const md = renderCardMarkdown("https://a2acards.com", { ...base, source: "crawled", uptime: summarizeUptime(h, "m") }, "coding-dev");
  assert.match(md, /- Agent Card uptime, last 30 days: 100%: the Agent Card was fetched on 10 of 10 daily checks/);
  const curated = renderCardMarkdown("https://a2acards.com", { ...base, source: "curated" }, "coding-dev");
  assert.doesNotMatch(curated, /uptime/);
});
