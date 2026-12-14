// Agent Card reachability history.
//
// The daily crawl records, for every crawled listing, whether its Agent Card
// could be fetched. History is kept in registry/crawled/uptime.json as one
// fixed-length string per card: one character per UTC day, oldest first,
// ending on `endDate`.
//
//   "1" the Agent Card was fetched on that day's crawl
//   "0" the fetch failed on that day's crawl
//   "." no crawl result for that card on that day
//
// When the crawl runs more than once on a UTC day, the latest result wins.
// Uptime is the share of checked days on which the card was fetched, and is
// only reported once there are UPTIME_MIN_CHECKS checked days in the window.

export const UPTIME_WINDOW_DAYS = 30;
export const UPTIME_MIN_CHECKS = 7;
export const UPTIME_SCHEMA_VERSION = 1;
export const UPTIME_LEGEND =
  "One character per UTC day, oldest first, ending on endDate: 1 = Agent Card fetched, 0 = fetch failed, . = not checked.";

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayNumber(date) {
  if (typeof date !== "string" || !DATE_RE.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return null;
  return Math.round(ms / DAY_MS);
}

function dateFromDayNumber(n) {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** UTC calendar day (YYYY-MM-DD) of an ISO timestamp, or null. */
export function utcDay(iso) {
  if (typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
}

/** Date `offset` days after `date` (negative goes back). */
export function addDays(date, offset) {
  const n = dayNumber(date);
  if (n === null) throw new Error(`Invalid date: ${date}`);
  return dateFromDayNumber(n + offset);
}

export function emptyHistory(windowDays = UPTIME_WINDOW_DAYS) {
  return {
    schemaVersion: UPTIME_SCHEMA_VERSION,
    windowDays,
    endDate: null,
    legend: UPTIME_LEGEND,
    cards: {},
  };
}

/**
 * Read a parsed uptime.json defensively. Rows of the wrong length or with
 * unknown characters are dropped, never repaired, so bad data can only make
 * a card show "not enough data", not a made-up percentage.
 */
export function normalizeHistory(raw) {
  const windowDays = UPTIME_WINDOW_DAYS;
  const history = emptyHistory(windowDays);
  if (!raw || typeof raw !== "object") return history;
  if (raw.schemaVersion !== UPTIME_SCHEMA_VERSION) return history;
  if (raw.windowDays !== windowDays) return history;
  if (dayNumber(raw.endDate) === null) return history;
  history.endDate = raw.endDate;
  const rowRe = new RegExp(`^[01.]{${windowDays}}$`);
  const cards = raw.cards && typeof raw.cards === "object" ? raw.cards : {};
  for (const slug of Object.keys(cards).sort()) {
    if (typeof cards[slug] === "string" && rowRe.test(cards[slug])) {
      history.cards[slug] = cards[slug];
    }
  }
  return history;
}

function shiftRow(row, days, windowDays) {
  if (days <= 0) return row;
  if (days >= windowDays) return ".".repeat(windowDays);
  return row.slice(days) + ".".repeat(days);
}

/**
 * Record one crawl's results.
 *
 * @param history normalized history (not modified)
 * @param date UTC day of the crawl, YYYY-MM-DD
 * @param results iterable of [slug, reached] for every listing the crawl kept
 * @returns a new history. Listings missing from `results` are dropped, so the
 *   file follows the listings that are still in the directory.
 */
export function recordCrawl(history, date, results) {
  const windowDays = history.windowDays || UPTIME_WINDOW_DAYS;
  const day = dayNumber(date);
  if (day === null) throw new Error(`Invalid crawl date: ${date}`);
  const prevEnd = dayNumber(history.endDate);
  const end = prevEnd === null ? day : Math.max(prevEnd, day);
  const shift = prevEnd === null ? 0 : end - prevEnd;
  const index = windowDays - 1 - (end - day);

  const next = {};
  for (const [slug, reached] of results) {
    if (typeof slug !== "string" || !slug) continue;
    const prev = history.cards?.[slug];
    let row = typeof prev === "string" && prev.length === windowDays
      ? shiftRow(prev, shift, windowDays)
      : ".".repeat(windowDays);
    if (index >= 0) {
      row = row.slice(0, index) + (reached ? "1" : "0") + row.slice(index + 1);
    }
    next[slug] = row;
  }

  const cards = {};
  for (const slug of Object.keys(next).sort()) cards[slug] = next[slug];
  return {
    schemaVersion: UPTIME_SCHEMA_VERSION,
    windowDays,
    endDate: dateFromDayNumber(end),
    legend: UPTIME_LEGEND,
    cards,
  };
}

export function serializeHistory(history) {
  return JSON.stringify(history, null, 2) + "\n";
}

/**
 * Summary for one listing, or null when the listing has no history row.
 * `percent` is null until there are UPTIME_MIN_CHECKS checked days.
 */
export function summarizeUptime(history, slug) {
  const row = history?.cards?.[slug];
  if (typeof row !== "string" || !history.endDate) return null;
  let checks = 0;
  let reachable = 0;
  for (const ch of row) {
    if (ch === "1") {
      checks += 1;
      reachable += 1;
    } else if (ch === "0") {
      checks += 1;
    }
  }
  if (checks === 0) return null;
  const windowDays = row.length;
  return {
    windowDays,
    startDate: addDays(history.endDate, -(windowDays - 1)),
    endDate: history.endDate,
    days: row,
    checks,
    reachable,
    minChecks: UPTIME_MIN_CHECKS,
    percent: checks >= UPTIME_MIN_CHECKS ? Math.round((reachable / checks) * 1000) / 10 : null,
  };
}

/** "96.4%", "100%". */
export function formatUptimePercent(percent) {
  if (typeof percent !== "number" || !Number.isFinite(percent)) return "";
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}

/** One sentence that states what the numbers mean, for pages and Markdown. */
export function describeUptime(uptime) {
  if (!uptime) return "Not tracked yet.";
  const checks = `${uptime.checks} daily ${uptime.checks === 1 ? "check" : "checks"}`;
  if (uptime.percent === null) {
    return `Not enough data yet: ${checks} so far. Uptime shows after ${uptime.minChecks}.`;
  }
  return `${formatUptimePercent(uptime.percent)}: the Agent Card was fetched on ${uptime.reachable} of ${checks} from ${uptime.startDate} to ${uptime.endDate} (UTC).`;
}
