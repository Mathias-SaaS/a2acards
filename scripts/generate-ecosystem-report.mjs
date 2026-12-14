#!/usr/bin/env node
// Builds one monthly A2A ecosystem report from the crawl snapshots in git history.
//
//   npm run report:ecosystem -- --month 2027-01
//   npm run report:ecosystem -- --month 2026-12 --until 2026-12-13 --published 2026-12-14
//
// --month      Report id (YYYY-MM): the month the report is published in.
// --until      Last crawl day to include (YYYY-MM-DD, UTC). Default: the last day of --month.
// --published  Publication date. Default: the date already in the report file, or today (UTC).
// --ref        Git ref to read history from. Default: HEAD.
//
// A report covers every daily crawl after the previous report's last crawl, up to
// --until. The first report starts at the first crawl in history. Validator
// results come from re-running this repository's current validator on each stored
// card, so every report in a run uses the same rules. Needs full git history
// (run `git fetch --unshallow` in a shallow clone).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { validateRegistryEntry } from "../src/lib/a2a-validator.js";
import { mergeRegistryEntries } from "./registry-entries.mjs";
import { REPORTS_DIR, REPORT_ID_PATTERN, buildReport, loadReports } from "./ecosystem-report.mjs";

const REPOSITORY = "https://github.com/stliu/a2acards";
const CRAWL_PATH = "registry/crawled/cards.json";
const CURATED_DIR = "registry/cards";
const rootDir = path.resolve(import.meta.dirname, "..");

function git(args) {
  return execFileSync("git", args, { cwd: rootDir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const match = argv[i].match(/^--(month|until|published|ref)(?:=(.*))?$/);
    if (!match) throw new Error(`Unknown argument: ${argv[i]}`);
    const value = match[2] ?? argv[++i];
    if (!value) throw new Error(`--${match[1]} needs a value`);
    options[match[1]] = value;
  }
  return options;
}

function lastDayOfMonth(month) {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
}

function readCurated(commit) {
  const files = git(["ls-tree", "--name-only", commit, `${CURATED_DIR}/`])
    .split("\n")
    .filter((file) => file.endsWith(".json"))
    .sort();
  return files.flatMap((file) => {
    const entry = JSON.parse(git(["show", `${commit}:${file}`]));
    const slug = path.basename(file, ".json");
    return validateRegistryEntry(entry, slug).valid ? [entry] : [];
  });
}

/** Every crawl snapshot on the ref, oldest first, one per crawl time. */
function readSnapshots(ref) {
  const commits = git(["log", "--reverse", "--format=%H", ref, "--", CRAWL_PATH]).split("\n").filter(Boolean);
  const byCrawl = new Map();
  for (const commit of commits) {
    let crawled;
    try {
      crawled = JSON.parse(git(["show", `${commit}:${CRAWL_PATH}`]));
    } catch {
      continue;
    }
    const crawledAt = crawled.lastCrawledAt;
    if (typeof crawledAt !== "string" || Number.isNaN(Date.parse(crawledAt))) continue;
    // A later commit with the same crawl time (for example a merge) replaces the earlier one.
    byCrawl.set(crawledAt, { commit, crawledAt, crawled });
  }
  return [...byCrawl.values()]
    .sort((a, b) => a.crawledAt.localeCompare(b.crawledAt))
    .map(({ commit, crawledAt, crawled }) => ({
      commit,
      crawledAt,
      entries: mergeRegistryEntries({ curated: readCurated(commit), crawled: crawled.entries || [], now: crawledAt }),
    }));
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!REPORT_ID_PATTERN.test(options.month ?? "")) throw new Error("Pass --month YYYY-MM");
  const until = options.until ?? lastDayOfMonth(options.month);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new Error("--until must be YYYY-MM-DD");
  if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") {
    throw new Error("This clone is shallow, so older crawls are missing. Run `git fetch --unshallow` first.");
  }

  const reportPath = path.join(REPORTS_DIR, `${options.month}.json`);
  const existing = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, "utf8")) : null;
  const published = options.published ?? existing?.published ?? new Date().toISOString().slice(0, 10);

  const previous = loadReports().find((report) => report.id < options.month);
  const snapshots = readSnapshots(options.ref ?? "HEAD");
  const untilEnd = `${until}T23:59:59.999Z`;
  const inPeriod = snapshots.filter((snapshot) =>
    snapshot.crawledAt <= untilEnd && (!previous || snapshot.crawledAt > previous.period.to)
  );
  let baseline;
  if (previous) {
    baseline = snapshots.find((snapshot) => snapshot.crawledAt === previous.period.to);
    if (!baseline) throw new Error(`Could not find the crawl from ${previous.period.to} that ended report ${previous.id}.`);
  }

  const command = ["npm run report:ecosystem --", `--month ${options.month}`, `--until ${until}`, `--published ${published}`].join(" ");
  const report = buildReport({ id: options.month, published, snapshots: inPeriod, baseline, command, repository: REPOSITORY });

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(
    `Wrote ${path.relative(rootDir, reportPath)}: ${report.period.crawls} crawls from ${report.period.from} to ${report.period.to}; ` +
      `${report.end.v1Pass} of ${report.end.total} cards pass A2A v1.0.`
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
