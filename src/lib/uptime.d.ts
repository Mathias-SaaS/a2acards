export interface UptimeHistory {
  schemaVersion: number;
  windowDays: number;
  endDate: string | null;
  legend: string;
  cards: Record<string, string>;
}

export interface UptimeSummary {
  windowDays: number;
  startDate: string;
  endDate: string;
  /** One character per UTC day, oldest first: 1 fetched, 0 failed, . not checked. */
  days: string;
  checks: number;
  reachable: number;
  minChecks: number;
  /** Null until there are `minChecks` checked days. */
  percent: number | null;
}

export declare const UPTIME_WINDOW_DAYS: number;
export declare const UPTIME_MIN_CHECKS: number;
export declare const UPTIME_SCHEMA_VERSION: number;
export declare const UPTIME_LEGEND: string;
export declare function utcDay(iso: unknown): string | null;
export declare function addDays(date: string, offset: number): string;
export declare function emptyHistory(windowDays?: number): UptimeHistory;
export declare function normalizeHistory(raw: unknown): UptimeHistory;
export declare function recordCrawl(
  history: UptimeHistory,
  date: string,
  results: Iterable<[string, boolean]>,
): UptimeHistory;
export declare function serializeHistory(history: UptimeHistory): string;
export declare function summarizeUptime(history: UptimeHistory, slug: string): UptimeSummary | null;
export declare function formatUptimePercent(percent: number | null | undefined): string;
export declare function describeUptime(uptime: UptimeSummary | null | undefined): string;
