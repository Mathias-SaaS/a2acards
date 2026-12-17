import { CATEGORY_SLUGS, escapeHtml as esc } from "./render-home.mjs";
import { getValidatorRule, validatorRulePath } from "../src/lib/validator-rules.js";
import { ruleSeverity } from "./ecosystem-report.mjs";

// Turns a committed report (src/content/reports/<id>.json) into its page,
// its Markdown copy and its entry on /reports/. All wording is filled in from
// the report's figures, so the text can't drift from the data.

const countFormat = new Intl.NumberFormat("en-US");
const dayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });
const shortDayFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const monthFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "long" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const LINK = "font-medium text-[#176345] underline underline-offset-2";
const CHART_SERIES = [
  { key: "total", label: "Indexed cards", color: "#257de0" },
  { key: "reachable", label: "Reachable discovery URLs", color: "#f47230" },
  { key: "v1Pass", label: "Pass A2A v1.0", color: "#00b894" },
];

const n = (value) => countFormat.format(value ?? 0);
const day = (iso) => dayFormat.format(new Date(iso));
const shortDay = (iso) => shortDayFormat.format(new Date(iso));

export function percent(part, whole) {
  if (!whole) return "0%";
  return `${(Math.round((part / whole) * 1000) / 10).toFixed(1)}%`;
}

function signed(delta) {
  if (delta > 0) return `+${n(delta)}`;
  if (delta < 0) return `−${n(-delta)}`;
  return "0";
}

export function reportMonthName(report) {
  return monthFormat.format(new Date(`${report.id}-01T00:00:00Z`));
}

export function reportTitle(report) {
  return `A2A ecosystem report: ${reportMonthName(report)}`;
}

export function reportPath(report) {
  return `/reports/${report.id}/`;
}

export function reportPeriodText(report) {
  const crawls = report.period.crawls === 1 ? "1 daily crawl" : `${n(report.period.crawls)} daily crawls`;
  return `${crawls} from ${day(report.period.from)} to ${day(report.period.to)} (last crawl ${timeFormat.format(new Date(report.period.to))} UTC)`;
}

export function reportSummary(report) {
  const { end } = report;
  return `On the ${day(report.period.to)} crawl, ${n(end.v1Pass)} of ${n(end.total)} public A2A Agent Cards (${percent(end.v1Pass, end.total)}) passed the A2A v1.0 schema check. Based on ${reportPeriodText(report)}.`;
}

function comparisonLabel(report) {
  return report.comparison.kind === "previous-report" ? "the previous report's last crawl" : "the first crawl in this period";
}

function movement(now, before) {
  if (now > before) return `up from ${n(before)}`;
  if (now < before) return `down from ${n(before)}`;
  return "unchanged";
}

function ruleTitle(id) {
  return getValidatorRule(id)?.title ?? id;
}

function topRule(rules, severity) {
  const found = Object.entries(rules).find(([id]) => ruleSeverity(id) === severity);
  return found ? { id: found[0], cards: found[1] } : null;
}

/**
 * Key findings as lists of parts. A part is a string or {text, href}.
 * @returns {Array<Array<string | {text: string, href: string}>>}
 */
export function keyFindings(report) {
  const { start, end, changes } = report;
  const startDay = day(report.comparison.crawledAt);
  const findings = [];

  findings.push([
    `The directory indexed ${n(end.total)} Agent Cards on ${day(report.period.to)}, ${movement(end.total, start.total)} on ${startDay}. ${n(changes.added)} cards were added and ${n(changes.removed)} dropped out of the index.`,
  ]);
  findings.push([
    `${n(end.v1Pass)} cards (${percent(end.v1Pass, end.total)}) pass the `,
    { text: "A2A v1.0 schema check", href: "/validator/" },
    `, ${movement(end.v1Pass, start.v1Pass)} (${percent(start.v1Pass, start.total)}). Of the cards added in this period, ${n(changes.addedPassing)} of ${n(changes.added)} (${percent(changes.addedPassing, changes.added)}) pass.`,
  ]);
  if (end.v1PassWithLegacyFields > 0) {
    findings.push([
      `${n(end.v1PassWithLegacyFields)} of the ${n(end.v1Pass)} passing cards still carry v0.3 fields such as top-level url next to supportedInterfaces. They pass, but the `,
      { text: "migration guide", href: "/guides/a2a-v0-3-to-v1/" },
      " shows how to drop the old fields.",
    ]);
  }
  const error = topRule(end.rules, "error");
  if (error) {
    findings.push([
      "The most common error is ",
      { text: ruleTitle(error.id), href: validatorRulePath(error.id) ?? "/validator/rules/" },
      `, found on ${n(error.cards)} of ${n(end.checkedBySchema)} checked cards (${percent(error.cards, end.checkedBySchema)}).`,
    ]);
  }
  const warning = topRule(end.rules, "warning");
  if (warning) {
    findings.push([
      "The most common warning is ",
      { text: ruleTitle(warning.id), href: validatorRulePath(warning.id) ?? "/validator/rules/" },
      `, on ${n(warning.cards)} cards (${percent(warning.cards, end.checkedBySchema)}).`,
    ]);
  }
  const latency = end.discovery.medianLatencyMs !== null
    ? ` The median response time of reachable discovery URLs was ${n(end.discovery.medianLatencyMs)} ms.`
    : "";
  findings.push([
    `On the last crawl, ${n(end.discovery.reachable)} of ${n(end.discovery.measured)} crawled discovery URLs (${percent(end.discovery.reachable, end.discovery.measured)}) returned an Agent Card, and ${n(end.discovery.unreachable)} failed.${latency}`,
  ]);
  const bindings = end.declaredBindings;
  const coreText = ["JSONRPC", "HTTP+JSON", "GRPC"]
    .map((binding) => `${binding} ${n(bindings[binding] ?? 0)}`)
    .join(", ");
  findings.push([
    `Declared protocol bindings: ${coreText}. A card can declare more than one.`,
  ]);
  findings.push([
    `${n(end.capabilities.streaming)} cards declare streaming, ${n(end.capabilities.pushNotifications)} declare push notifications, ${n(end.capabilities.securitySchemes)} declare security schemes and ${n(end.capabilities.signed)} carry signatures.`,
  ]);
  return findings;
}

function partsHtml(parts) {
  return parts
    .map((part) => (typeof part === "string" ? esc(part) : `<a class="${LINK}" href="${esc(part.href)}">${esc(part.text)}</a>`))
    .join("");
}

function partsMarkdown(origin, parts) {
  return parts
    .map((part) => (typeof part === "string" ? part : `[${part.text}](${part.href.startsWith("/") ? origin + part.href : part.href})`))
    .join("");
}

function niceMax(value) {
  if (value <= 10) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const max = Math.ceil(value / (step * magnitude)) * step * magnitude;
    if (max >= value) return max;
  }
  return value;
}

/** Line chart of the daily figures. Labels and a table carry the same numbers, so color is never the only cue. */
export function renderSeriesChart(series) {
  const width = 720;
  const height = 280;
  const pad = { top: 16, right: 64, bottom: 32, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const times = series.map((point) => Date.parse(point.crawledAt));
  const t0 = times[0];
  const t1 = times.at(-1);
  const max = niceMax(Math.max(...series.flatMap((point) => CHART_SERIES.map((s) => point[s.key]))));
  const x = (t) => pad.left + (t1 === t0 ? plotW / 2 : ((t - t0) / (t1 - t0)) * plotW);
  const y = (v) => pad.top + plotH - (v / max) * plotH;
  const fmt = (value) => Math.round(value * 10) / 10;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const grid = ticks
    .map((tick) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${fmt(y(tick))}" y2="${fmt(y(tick))}" stroke="#EEF0F4" stroke-width="1"/>
      <text x="${pad.left - 8}" y="${fmt(y(tick) + 4)}" text-anchor="end" font-size="12" fill="#6B7482">${n(tick)}</text>`)
    .join("\n      ");

  const labelEvery = Math.max(1, Math.ceil(series.length / 6));
  const xLabels = series
    .map((point, index) => ({ point, index }))
    .filter(({ index }) => index % labelEvery === 0 || index === series.length - 1)
    .filter(({ index }, i, all) => index === series.length - 1 || all.at(-1).index - index >= labelEvery / 2)
    .map(({ point }) => `<text x="${fmt(x(Date.parse(point.crawledAt)))}" y="${height - 10}" text-anchor="middle" font-size="12" fill="#6B7482">${esc(shortDay(point.crawledAt))}</text>`)
    .join("\n      ");

  // End labels, nudged apart so close values don't overlap.
  const ends = CHART_SERIES.map((s) => ({ ...s, value: series.at(-1)[s.key], y: y(series.at(-1)[s.key]) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i += 1) {
    if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  }

  const lines = CHART_SERIES.map((s) => {
    const points = series.map((point) => `${fmt(x(Date.parse(point.crawledAt)))},${fmt(y(point[s.key]))}`).join(" ");
    const last = series.at(-1);
    return `<polyline points="${points}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${fmt(x(Date.parse(last.crawledAt)))}" cy="${fmt(y(last[s.key]))}" r="4" fill="${s.color}" stroke="#FFFFFF" stroke-width="2"/>`;
  }).join("\n      ");

  const endLabels = ends
    .map((s) => `<text x="${width - pad.right + 10}" y="${fmt(s.y + 4)}" font-size="12" font-weight="600" fill="#111418">${n(s.value)}</text>`)
    .join("\n      ");

  // Invisible hover targets, one per crawl, with the day's figures as a tooltip.
  const step = series.length > 1 ? plotW / (series.length - 1) : plotW;
  const hover = series
    .map((point) => {
      const cx = x(Date.parse(point.crawledAt));
      const label = `${day(point.crawledAt)}: ${n(point.total)} indexed, ${n(point.reachable)} reachable, ${n(point.v1Pass)} pass v1.0`;
      return `<rect x="${fmt(cx - step / 2)}" y="${pad.top}" width="${fmt(step)}" height="${plotH}" fill="transparent"><title>${esc(label)}</title></rect>`;
    })
    .join("\n      ");

  const legend = CHART_SERIES.map(
    (s) => `<li class="flex items-center gap-1.5"><span aria-hidden="true" class="inline-block h-[3px] w-4 rounded" style="background:${s.color}"></span>${esc(s.label)}</li>`
  ).join("");

  const last = series.at(-1);
  const aria = `Daily figures from ${day(series[0].crawledAt)} to ${day(last.crawledAt)}. On the last crawl: ${n(last.total)} indexed cards, ${n(last.reachable)} reachable discovery URLs, ${n(last.v1Pass)} cards passing A2A v1.0.`;

  return `<figure class="space-y-3">
      <ul class="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[#4F5866]" aria-label="Legend">${legend}</ul>
      <svg viewBox="0 0 ${width} ${height}" class="h-auto w-full" role="img" aria-label="${esc(aria)}">
      ${grid}
      ${xLabels}
      ${lines}
      ${endLabels}
      ${hover}
      </svg>
    </figure>`;
}

function table(headers, rows, { numeric = [] } = {}) {
  const align = (index) => (numeric.includes(index) ? "text-right font-mono" : "");
  return `<div class="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
      <table class="w-full text-left text-[13px]">
        <thead class="border-b border-[#E2E6EC] bg-[#F7F8FA] text-[12px] text-[#6B7482]">
          <tr>${headers.map((header, index) => `<th scope="col" class="px-3 py-2 font-medium ${align(index)}">${esc(header)}</th>`).join("")}</tr>
        </thead>
        <tbody class="divide-y divide-[#EEF0F4]">
          ${rows
            .map((row) => `<tr>${row.map((cell, index) => `<td class="px-3 py-2 ${align(index)} ${index === 0 ? "text-[#111418]" : "text-[#4F5866]"}">${cell}</td>`).join("")}</tr>`)
            .join("\n          ")}
        </tbody>
      </table>
    </div>`;
}

/** Rows shared by the HTML table and the Markdown table: [label, start, end, change]. */
export function glanceRows(report) {
  const { start, end } = report;
  const rate = (s) => (s.total ? (s.v1Pass / s.total) * 100 : 0);
  const rows = [
    ["Indexed Agent Cards", n(start.total), n(end.total), signed(end.total - start.total)],
    ["Pass A2A v1.0", n(start.v1Pass), n(end.v1Pass), signed(end.v1Pass - start.v1Pass)],
    ["v1.0 pass rate", percent(start.v1Pass, start.total), percent(end.v1Pass, end.total), `${signed(Math.round((rate(end) - rate(start)) * 10) / 10)} pts`],
    ["Pure v1.0 card shape", n(start.specVersions["1.0"]), n(end.specVersions["1.0"]), signed(end.specVersions["1.0"] - start.specVersions["1.0"])],
    ["Mixed v0.3 and v1.0 fields", n(start.specVersions.mixed), n(end.specVersions.mixed), signed(end.specVersions.mixed - start.specVersions.mixed)],
    ["Legacy v0.3 card shape", n(start.specVersions["0.3-legacy"]), n(end.specVersions["0.3-legacy"]), signed(end.specVersions["0.3-legacy"] - start.specVersions["0.3-legacy"])],
    ["Reachable discovery URLs", n(start.discovery.reachable), n(end.discovery.reachable), signed(end.discovery.reachable - start.discovery.reachable)],
    ["Unreachable discovery URLs", n(start.discovery.unreachable), n(end.discovery.unreachable), signed(end.discovery.unreachable - start.discovery.unreachable)],
    ["Declare streaming", n(start.capabilities.streaming), n(end.capabilities.streaming), signed(end.capabilities.streaming - start.capabilities.streaming)],
    ["Declare push notifications", n(start.capabilities.pushNotifications), n(end.capabilities.pushNotifications), signed(end.capabilities.pushNotifications - start.capabilities.pushNotifications)],
    ["Declare security schemes", n(start.capabilities.securitySchemes), n(end.capabilities.securitySchemes), signed(end.capabilities.securitySchemes - start.capabilities.securitySchemes)],
    ["Carry signatures", n(start.capabilities.signed), n(end.capabilities.signed), signed(end.capabilities.signed - start.capabilities.signed)],
  ];
  return rows;
}

/** [rule id, title, level, cards at end, share, change] for every rule hit at the start or end. */
export function ruleRows(report) {
  const { start, end } = report;
  const ids = [...new Set([...Object.keys(end.rules), ...Object.keys(start.rules)])];
  return ids
    .map((id) => ({ id, endCards: end.rules[id] ?? 0, startCards: start.rules[id] ?? 0 }))
    .sort((a, b) => b.endCards - a.endCards || a.id.localeCompare(b.id))
    .map(({ id, endCards, startCards }) => ({
      id,
      title: ruleTitle(id),
      level: ruleSeverity(id) === "error" ? "Error" : "Warning",
      cards: endCards,
      share: percent(endCards, end.checkedBySchema),
      change: signed(endCards - startCards),
    }));
}

/** Declared bindings, with the long tail of single-card custom bindings folded into one row. */
export function bindingRows(report) {
  const { start, end } = report;
  const core = ["JSONRPC", "HTTP+JSON", "GRPC"];
  const shown = new Set(core);
  for (const [binding, count] of Object.entries(end.declaredBindings)) {
    if (count >= 2) shown.add(binding);
  }
  const rows = [...shown].map((binding) => [binding, end.declaredBindings[binding] ?? 0, start.declaredBindings[binding] ?? 0]);
  const sumHidden = (counts) => Object.entries(counts).reduce((sum, [binding, count]) => (shown.has(binding) ? sum : sum + count), 0);
  const otherEnd = sumHidden(end.declaredBindings);
  const otherStart = sumHidden(start.declaredBindings);
  const otherNames = Object.keys(end.declaredBindings).filter((binding) => !shown.has(binding)).length;
  rows.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (otherNames > 0) rows.push([`Other bindings declared by one card each (${n(otherNames)})`, otherEnd, otherStart]);
  return rows.map(([name, endCount, startCount]) => ({
    name,
    cards: endCount,
    share: percent(endCount, end.total),
    change: signed(endCount - startCount),
  }));
}

function categoryRows(report) {
  const { start, end } = report;
  return Object.entries(end.categories).map(([name, count]) => ({
    name,
    href: Object.hasOwn(CATEGORY_SLUGS, name) ? `/categories/${CATEGORY_SLUGS[name]}/` : null,
    cards: count,
    share: percent(count, end.total),
    change: signed(count - (start.categories[name] ?? 0)),
  }));
}

function cardLinks(cards, knownSlugs) {
  return cards
    .map((card) => knownSlugs.has(card.slug)
      ? `<a class="${LINK}" href="/cards/${esc(encodeURIComponent(card.slug))}/">${esc(card.name)}</a>`
      : esc(card.name))
    .join(", ");
}

function section(id, title, body) {
  return `<section class="space-y-3" aria-labelledby="${id}">
      <h2 id="${id}" class="text-xl font-semibold text-[#111418]">${esc(title)}</h2>
      ${body}
    </section>`;
}

export function reportCitation(origin, report) {
  return `A2A Cards, "${reportTitle(report)}", ${day(report.published)}: ${n(report.end.v1Pass)} of ${n(report.end.total)} indexed A2A Agent Cards pass the v1.0 schema check (crawl of ${day(report.period.to)}). ${origin}${reportPath(report)}`;
}

/**
 * @param {object} report
 * @param {{origin: string, knownSlugs?: Set<string>, newer?: object, older?: object}} options
 */
export function renderReportContent(report, { origin, knownSlugs = new Set(), newer, older } = {}) {
  const { start, end, changes } = report;
  const comparedTo = `${day(report.comparison.crawledAt)}, ${comparisonLabel(report)}`;

  const findings = `<ul class="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-[#2B323C]">
      ${keyFindings(report).map((parts) => `<li>${partsHtml(parts)}</li>`).join("\n      ")}
    </ul>`;

  const dailyTable = table(
    ["Crawl (UTC)", "Indexed", "Reachable", "Unreachable", "Pass v1.0"],
    report.series.map((point) => [
      `<time datetime="${esc(point.crawledAt)}">${esc(day(point.crawledAt))} ${esc(timeFormat.format(new Date(point.crawledAt)))}</time>`,
      n(point.total), n(point.reachable), n(point.unreachable), n(point.v1Pass),
    ]),
    { numeric: [1, 2, 3, 4] }
  );

  const glance = table(
    ["Measure", day(report.comparison.crawledAt), day(report.period.to), "Change"],
    glanceRows(report).map((row) => row.map(esc)),
    { numeric: [1, 2, 3] }
  );

  const rules = ruleRows(report);
  const rulesTable = rules.length
    ? table(
        ["Validator rule", "Level", "Cards", "Share", "Change"],
        rules.map((rule) => [
          `<a class="${LINK}" href="${esc(validatorRulePath(rule.id) ?? "/validator/rules/")}">${esc(rule.title)}</a><div class="mt-0.5 font-mono text-[11px] text-[#6B7482]">${esc(rule.id)}</div>`,
          esc(rule.level), n(rule.cards), esc(rule.share), esc(rule.change),
        ]),
        { numeric: [2, 3, 4] }
      )
    : `<p class="text-[14px] text-[#4F5866]">No validator findings on the last crawl.</p>`;

  const bindingsTable = table(
    ["Declared binding", "Cards", "Share of indexed", "Change"],
    bindingRows(report).map((row) => [`<span class="break-all font-mono text-[12px]">${esc(row.name)}</span>`, n(row.cards), esc(row.share), esc(row.change)]),
    { numeric: [1, 2, 3] }
  );

  const categoriesTable = table(
    ["Category", "Cards", "Share", "Change"],
    categoryRows(report).map((row) => [
      row.href ? `<a class="${LINK}" href="${esc(row.href)}">${esc(row.name)}</a>` : esc(row.name),
      n(row.cards), esc(row.share), esc(row.change),
    ]),
    { numeric: [1, 2, 3] }
  );

  const movers = [
    `<p class="text-[14px] leading-relaxed text-[#4F5866]">Compared with ${esc(comparedTo)}: ${n(changes.added)} cards were added (${n(changes.addedPassing)} of them pass v1.0) and ${n(changes.removed)} left the index.</p>`,
    changes.newlyPassing.length
      ? `<p class="text-[14px] leading-relaxed text-[#4F5866]">Cards that were already listed and now pass v1.0 (${n(changes.newlyPassing.length)}): ${cardLinks(changes.newlyPassing, knownSlugs)}.</p>`
      : `<p class="text-[14px] leading-relaxed text-[#4F5866]">No card that was already listed changed from failing to passing v1.0.</p>`,
    changes.stoppedPassing.length
      ? `<p class="text-[14px] leading-relaxed text-[#4F5866]">Cards that passed v1.0 before and no longer do (${n(changes.stoppedPassing.length)}): ${cardLinks(changes.stoppedPassing, knownSlugs)}.</p>`
      : `<p class="text-[14px] leading-relaxed text-[#4F5866]">No listed card stopped passing v1.0.</p>`,
  ].join("\n      ");

  const method = `<ul class="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-[#4F5866]">
        <li>The figures come from the daily crawl snapshots stored in <a class="${LINK}" href="${esc(report.source.repository)}">the a2acards repository</a> at <code class="font-mono text-[12px]">${esc(report.source.path)}</code>, commits <code class="font-mono text-[12px]">${esc(report.source.firstCommit.slice(0, 7))}</code> to <code class="font-mono text-[12px]">${esc(report.source.lastCommit.slice(0, 7))}</code>, plus the directory's own curated card.</li>
        <li>Each snapshot is checked again with the current <a class="${LINK}" href="/validator/">A2A v1.0 validator</a>, so every crawl is judged by the same rules. Rule counts count each card once per rule. MCP-only listings are left out of rule counts.</li>
        <li>A reachable discovery URL returned recognizable Agent Card JSON on that crawl. Cards that fail repeated checks stay listed as unreachable for a while before they are removed. Response time runs from the request to the response headers.</li>
        <li>Bindings and capabilities are what each card declares. The crawler doesn't call agent endpoints.</li>
        <li>Changes compare the last crawl with ${esc(comparedTo)}. Cards are matched by their directory slug.</li>
        <li>To reproduce the data, check out the commit that added this report and run <code class="font-mono text-[12px]">${esc(report.source.command)}</code>.</li>
      </ul>`;

  const pager = newer || older
    ? `<nav class="grid gap-3 border-t border-[#E2E6EC] pt-6 sm:grid-cols-2" aria-label="More reports">
      ${older ? `<a href="${reportPath(older)}" class="rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#0A7C59]"><span class="text-[12px] text-[#6B7482]">Previous report</span><span class="mt-1 block text-[14px] font-medium text-[#111418]">${esc(reportTitle(older))}</span></a>` : "<span></span>"}
      ${newer ? `<a href="${reportPath(newer)}" class="rounded-lg border border-[#E2E6EC] bg-white p-4 text-right hover:border-[#0A7C59]"><span class="text-[12px] text-[#6B7482]">Next report</span><span class="mt-1 block text-[14px] font-medium text-[#111418]">${esc(reportTitle(newer))}</span></a>` : ""}
    </nav>`
    : "";

  return `<article class="mx-auto max-w-3xl space-y-8">
    <nav class="flex flex-wrap items-center gap-2 text-[12px] text-[#6B7482]" aria-label="Breadcrumb">
      <a href="/reports/" class="hover:text-[#111418] hover:underline">Reports</a>
      <span>/</span>
      <span>${esc(reportMonthName(report))}</span>
    </nav>
    <header class="space-y-3 border-b border-[#E2E6EC] pb-6">
      <h1 class="text-3xl font-semibold leading-tight text-[#111418] sm:text-4xl">${esc(reportTitle(report))}</h1>
      <p class="text-[17px] leading-relaxed text-[#4F5866]">How public A2A Agent Cards changed, measured from ${esc(reportPeriodText(report))}.</p>
      <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6B7482]">
        <span>Published <time datetime="${esc(report.published)}">${esc(day(report.published))}</time></span>
        <a href="/reports/${esc(report.id)}.json" class="font-mono hover:text-[#0A7C59] hover:underline">Data (JSON)</a>
        <a href="/reports/${esc(report.id)}.md" class="font-mono hover:text-[#0A7C59] hover:underline">Markdown</a>
        <a href="/stats/" class="hover:text-[#0A7C59] hover:underline">Live stats</a>
      </p>
    </header>

    <dl class="grid grid-cols-2 gap-3 md:grid-cols-4">
      ${[
        ["Indexed Agent Cards", n(end.total), `${signed(end.total - start.total)} since ${shortDay(report.comparison.crawledAt)}`],
        ["Pass A2A v1.0", n(end.v1Pass), percent(end.v1Pass, end.total)],
        ["Reachable discovery URLs", n(end.discovery.reachable), `of ${n(end.discovery.measured)} crawled`],
        ["Crawls in period", n(report.period.crawls), `${shortDay(report.period.from)} to ${shortDay(report.period.to)}`],
      ].map(([label, value, note]) => `<div class="rounded-lg border border-[#E2E6EC] bg-white p-4">
        <dt class="text-[12px] font-medium text-[#4F5866]">${esc(label)}</dt>
        <dd class="mt-1 font-mono text-[26px] font-semibold text-[#111418]">${esc(value)}</dd>
        <dd class="mt-1 text-[12px] text-[#4F5866]">${esc(note)}</dd>
      </div>`).join("\n      ")}
    </dl>

    ${section("findings", "Key findings", findings)}
    ${section("daily", "Daily crawl results", `${renderSeriesChart(report.series)}
      <details class="rounded-lg border border-[#E2E6EC] bg-white p-3">
        <summary class="cursor-pointer text-[13px] font-medium text-[#111418]">Table of daily figures</summary>
        <div class="mt-3">${dailyTable}</div>
      </details>`)}
    ${section("glance", "At a glance", glance)}
    ${section("rules", "Validator findings", `<p class="text-[14px] leading-relaxed text-[#4F5866]">How many of the ${n(end.checkedBySchema)} checked cards trigger each <a class="${LINK}" href="/validator/rules/">validator rule</a> on the last crawl. Each rule page explains the cause and the fix.</p>
      ${rulesTable}`)}
    ${section("bindings", "Declared protocol bindings", bindingsTable)}
    ${section("categories", "Cards by category", categoriesTable)}
    ${section("changes", "Cards that changed", movers)}
    ${section("method", "How this report was made", method)}
    ${section("cite", "Cite this report", `<pre class="overflow-x-auto whitespace-pre-wrap rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-3 font-mono text-[12px] leading-relaxed text-[#111418]">${esc(reportCitation(origin, report))}</pre>`)}
    ${pager}
  </article>`;
}

function mdTable(headers, rows) {
  const clean = (cell) => String(cell).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [
    `| ${headers.map(clean).join(" | ")} |`,
    `| ${headers.map((_, index) => (index === 0 ? "---" : "---:")).join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(clean).join(" | ")} |`),
  ].join("\n");
}

export function renderReportMarkdown(origin, report) {
  const { end, changes } = report;
  const comparedTo = `${day(report.comparison.crawledAt)}, ${comparisonLabel(report)}`;
  const cardList = (cards) => cards.map((card) => `[${card.name}](${origin}/cards/${encodeURIComponent(card.slug)}/)`).join(", ");
  return `# ${reportTitle(report)}

Published ${day(report.published)}. Covers ${reportPeriodText(report)}.

Source: ${origin}${reportPath(report)} · Data: ${origin}/reports/${report.id}.json

## Key findings

${keyFindings(report).map((parts) => `- ${partsMarkdown(origin, parts)}`).join("\n")}

## Daily crawl results

${mdTable(
  ["Crawl (UTC)", "Indexed", "Reachable", "Unreachable", "Pass v1.0"],
  report.series.map((point) => [point.crawledAt.slice(0, 16).replace("T", " "), n(point.total), n(point.reachable), n(point.unreachable), n(point.v1Pass)])
)}

## At a glance

${mdTable(["Measure", day(report.comparison.crawledAt), day(report.period.to), "Change"], glanceRows(report))}

## Validator findings

Cards that trigger each rule on the last crawl, out of ${n(end.checkedBySchema)} checked. Rule pages: ${origin}/validator/rules/

${mdTable(["Rule", "Level", "Cards", "Share", "Change"], ruleRows(report).map((rule) => [`[${rule.title}](${origin}/validator/rules/${rule.id}/) (\`${rule.id}\`)`, rule.level, n(rule.cards), rule.share, rule.change]))}

## Declared protocol bindings

${mdTable(["Declared binding", "Cards", "Share of indexed", "Change"], bindingRows(report).map((row) => [`\`${row.name}\``, n(row.cards), row.share, row.change]))}

## Cards by category

${mdTable(["Category", "Cards", "Share", "Change"], categoryRows(report).map((row) => [row.name, n(row.cards), row.share, row.change]))}

## Cards that changed

Compared with ${comparedTo}: ${n(changes.added)} cards added (${n(changes.addedPassing)} pass v1.0), ${n(changes.removed)} removed.

- Now pass v1.0 (${n(changes.newlyPassing.length)}): ${changes.newlyPassing.length ? cardList(changes.newlyPassing) : "none"}
- No longer pass v1.0 (${n(changes.stoppedPassing.length)}): ${changes.stoppedPassing.length ? cardList(changes.stoppedPassing) : "none"}

## How this report was made

- Daily crawl snapshots from ${report.source.repository} at \`${report.source.path}\`, commits \`${report.source.firstCommit.slice(0, 7)}\` to \`${report.source.lastCommit.slice(0, 7)}\`, plus the directory's curated card.
- Every snapshot is checked again with the current A2A v1.0 validator. Rule counts count each card once per rule and leave out MCP-only listings.
- A reachable discovery URL returned recognizable Agent Card JSON on that crawl. Bindings and capabilities are what each card declares.
- Reproduce: check out the commit that added this report and run \`${report.source.command}\`.

## Cite this report

${reportCitation(origin, report)}
`;
}

export function reportJsonLd(origin, report) {
  const url = `${origin}${reportPath(report)}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Report",
        "@id": `${url}#report`,
        headline: reportTitle(report),
        name: reportTitle(report),
        description: reportSummary(report),
        datePublished: report.published,
        url,
        inLanguage: "en",
        publisher: { "@type": "Organization", name: "A2A Cards", url: `${origin}/` },
        about: { "@type": "Thing", name: "Agent2Agent (A2A) protocol Agent Cards" },
        isBasedOn: `${url}#dataset`,
      },
      {
        "@type": "Dataset",
        "@id": `${url}#dataset`,
        name: `${reportTitle(report)} data`,
        description: `Figures behind the report, from ${reportPeriodText(report)}.`,
        url,
        temporalCoverage: `${report.period.from}/${report.period.to}`,
        isAccessibleForFree: true,
        creator: { "@type": "Organization", name: "A2A Cards", url: `${origin}/` },
        distribution: [
          { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${origin}/reports/${report.id}.json` },
          { "@type": "DataDownload", encodingFormat: "text/markdown", contentUrl: `${origin}/reports/${report.id}.md` },
        ],
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
          { "@type": "ListItem", position: 2, name: "Reports", item: `${origin}/reports/` },
          { "@type": "ListItem", position: 3, name: reportMonthName(report), item: url },
        ],
      },
    ],
  };
}

export function renderReportsIndexContent(reports) {
  const list = reports.length
    ? `<ol class="divide-y divide-[#EEF0F4] rounded-lg border border-[#E2E6EC] bg-white" aria-label="Reports">
      ${reports
        .map((report) => `<li class="p-5">
        <article class="space-y-2">
          <time datetime="${esc(report.published)}" class="font-mono text-[12px] text-[#6B7482]">${esc(day(report.published))}</time>
          <h2 class="text-[17px] font-semibold leading-snug text-[#111418]"><a href="${reportPath(report)}" class="hover:text-[#0A7C59] hover:underline">${esc(reportTitle(report))}</a></h2>
          <p class="text-[14px] leading-relaxed text-[#4F5866]">${esc(reportSummary(report))}</p>
        </article>
      </li>`)
        .join("\n")}
    </ol>`
    : `<p class="rounded-lg border border-dashed border-[#D0D5DD] bg-white p-6 text-[14px] text-[#4F5866]">No reports yet.</p>`;
  return `<div class="mx-auto max-w-3xl space-y-6">
    <header class="space-y-2 border-b border-[#E2E6EC] pb-5">
      <h1 class="text-3xl font-semibold leading-tight text-[#111418]">A2A ecosystem reports</h1>
      <p class="text-[15px] leading-relaxed text-[#4F5866]">A monthly look at public A2A Agent Cards: how many there are, how many pass the v1.0 schema check, which validator rules they trip, and which bindings they declare. Each report is built from the directory's daily crawls and ships with its data. For today's numbers, see the <a class="${LINK}" href="/stats/">live stats</a>.</p>
    </header>
    ${list}
  </div>`;
}

export function renderLlmsReportsSection(origin, reports, limit = 6) {
  if (!reports.length) return "";
  return `## Ecosystem reports

- [All reports](${origin}/reports/): Monthly A2A Agent Card ecosystem reports built from the daily crawls.
${reports
  .slice(0, limit)
  .map((report) => `- [${reportTitle(report)}](${origin}${reportPath(report)}): ${reportSummary(report)} Data: ${origin}/reports/${report.id}.json`)
  .join("\n")}
`;
}
