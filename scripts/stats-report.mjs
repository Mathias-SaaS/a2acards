import { CATEGORY_SLUGS, escapeHtml } from "./render-home.mjs";

const countFormat = new Intl.NumberFormat("en-US");
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function discoveryMeasurement(entry) {
  const { health } = entry;
  if (
    entry.source !== "crawled" ||
    (health?.status !== "online" && health?.status !== "unreachable")
  ) return null;

  const checkedAt = Date.parse(health.lastCheckedAt);
  if (!Number.isFinite(checkedAt)) return null;

  const reachable = health.status === "online";
  return {
    checkedAt,
    reachable,
    latencyMs: reachable && Number.isFinite(health.latencyMs) && health.latencyMs >= 0
      ? health.latencyMs
      : null,
  };
}

export function summarizeDiscovery(entries) {
  let reachable = 0;
  let unreachable = 0;
  let timedReachable = 0;
  let first = Infinity;
  let last = -Infinity;

  for (const entry of entries) {
    const measurement = discoveryMeasurement(entry);
    if (!measurement) continue;

    if (measurement.reachable) reachable++;
    else unreachable++;
    if (measurement.latencyMs !== null) timedReachable++;
    first = Math.min(first, measurement.checkedAt);
    last = Math.max(last, measurement.checkedAt);
  }

  const sampleSize = reachable + unreachable;
  return {
    sampleSize,
    reachable,
    unreachable,
    timedReachable,
    ...(sampleSize > 0 ? {
      firstCheckedAt: new Date(first).toISOString(),
      lastCheckedAt: new Date(last).toISOString(),
    } : {}),
  };
}

function hasUrl(value) {
  return typeof value?.url === "string" && value.url.trim() !== "";
}

export function summarizeDeclaredBindings(entries) {
  const counts = Object.create(null);
  for (const { card, mcpUrl } of entries) {
    if (mcpUrl) continue;
    let declarations;
    if (Array.isArray(card.supportedInterfaces) && card.supportedInterfaces.length > 0) {
      declarations = card.supportedInterfaces.filter(hasUrl).map((entry) => entry.protocolBinding);
    } else {
      declarations = hasUrl(card) ? [card.preferredTransport] : [];
      if (Array.isArray(card.additionalInterfaces)) {
        declarations.push(...card.additionalInterfaces.filter(hasUrl).map((entry) =>
          entry.transport || entry.protocolBinding
        ));
      }
    }
    const bindings = new Set(declarations
      .filter((binding) => typeof binding === "string" && binding.trim())
      .map((binding) => binding.trim()));
    for (const binding of bindings) counts[binding] = (counts[binding] ?? 0) + 1;
  }
  return counts;
}

function renderTime(value) {
  const time = new Date(value ?? "");
  if (Number.isNaN(time.getTime())) return "Pending";
  return `<time datetime="${time.toISOString()}">${dateFormat.format(time)} UTC</time>`;
}

function measurementWindow(discovery) {
  if (discovery.sampleSize === 0) return "Pending";
  const last = renderTime(discovery.lastCheckedAt);
  if (discovery.firstCheckedAt === discovery.lastCheckedAt) return last;
  return `${renderTime(discovery.firstCheckedAt)} to ${last}`;
}

function countOf(value, total) {
  return `${countFormat.format(value)} of ${countFormat.format(total)}`;
}

function renderMetric(label, value, note) {
  return `<div class="rounded-lg border border-[#E2E6EC] bg-white p-4">
    <dt class="text-[12px] font-medium text-[#4F5866]">${escapeHtml(label)}</dt>
    <dd class="mt-1 font-mono text-[26px] font-semibold text-[#111418]">${countFormat.format(value)}</dd>
    <dd class="mt-1 text-[12px] text-[#4F5866]">${escapeHtml(note)}</dd>
  </div>`;
}

function renderBreakdown(counts, total, renderLabel) {
  return Object.entries(counts)
    .sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b))
    .map(([label, count]) => `<div class="flex items-start justify-between gap-3 text-[13px]">
      <dt class="min-w-0 break-all">${renderLabel(label)}</dt>
      <dd class="shrink-0 font-mono text-[#4F5866]">${countOf(count, total)}</dd>
    </div>`)
    .join("\n");
}

function renderCategory(category) {
  const label = escapeHtml(category);
  if (!Object.hasOwn(CATEGORY_SLUGS, category)) return label;
  return `<a href="/categories/${CATEGORY_SLUGS[category]}/" class="font-medium text-[#0A7C59] hover:underline">${label}</a>`;
}

function renderCardLink(entry) {
  const name = escapeHtml(entry.card.name);
  if (typeof entry.slug !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(entry.slug)) return name;
  return `<a href="/cards/${encodeURIComponent(entry.slug)}/" class="font-medium text-[#0A7C59] hover:underline">${name}</a>`;
}

function renderFastestTable(entries, discovery) {
  const fastest = entries.flatMap((entry) => {
    const measurement = discoveryMeasurement(entry);
    return measurement && measurement.latencyMs !== null
      ? [{ entry, latencyMs: measurement.latencyMs }]
      : [];
  }).sort((a, b) => a.latencyMs - b.latencyMs || String(a.entry.slug).localeCompare(String(b.entry.slug)))
    .slice(0, 12);

  if (fastest.length === 0) {
    return `<p class="text-[13px] text-[#4F5866]">Timing results will appear after a successful Agent Card discovery check.</p>`;
  }
  return `<p class="text-[13px] text-[#4F5866]">Showing ${countOf(fastest.length, discovery.timedReachable)} reachable discovery URLs with a recorded HTTP response time.</p>
    <div class="overflow-x-auto rounded-md border border-[#E2E6EC]">
      <table class="w-full border-collapse text-left text-[12px]">
        <thead class="border-b border-[#E2E6EC] bg-[#F7F8FA] text-[#4F5866]">
          <tr>
            <th scope="col" class="px-3 py-2 font-medium">Agent Card</th>
            <th scope="col" class="px-3 py-2 font-medium">Category</th>
            <th scope="col" class="px-3 py-2 font-medium">Discovery URL</th>
            <th scope="col" class="px-3 py-2 font-medium">Response time</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-[#EEF0F4]">
          ${fastest.map(({ entry, latencyMs }) => `<tr>
            <th scope="row" class="px-3 py-2 text-left font-medium">${renderCardLink(entry)}</th>
            <td class="px-3 py-2 text-[#4F5866]">${escapeHtml(entry.category)}</td>
            <td class="break-all px-3 py-2 font-mono text-[#4F5866]">${escapeHtml(entry.cardUrl)}</td>
            <td class="whitespace-nowrap px-3 py-2 font-mono text-[#0A7C59]">${countFormat.format(latencyMs)} ms</td>
          </tr>`).join("\n")}
        </tbody>
      </table>
    </div>`;
}

export function citationText(stats) {
  const date = typeof stats.lastCrawledAt === "string" ? stats.lastCrawledAt.slice(0, 10) : "";
  const snapshot = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `, snapshot ${date}` : "";
  return `A2A Cards, "A2A Agent Card Ecosystem Report"${snapshot}: ${countFormat.format(stats.v1Compliant ?? 0)} of ${countFormat.format(stats.total ?? 0)} indexed Agent Cards pass the A2A v1.0 schema check. https://a2acards.com/stats/`;
}

export function renderStatsContent({ stats, entries }) {
  const discovery = stats.discovery ?? summarizeDiscovery(entries);
  const declaredBindings = stats.byDeclaredBinding ?? summarizeDeclaredBindings(entries);
  const indexDenominator = `of ${countFormat.format(stats.total)} indexed cards`;
  const discoveryDenominator = `of ${countFormat.format(discovery.sampleSize)} measured cards`;

  return `<main class="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
    <div class="space-y-2 border-b border-[#E2E6EC] pb-4">
      <h1 class="text-[26px] font-semibold text-[#111418]">A2A Agent Card Ecosystem Report</h1>
      <p class="text-[14px] text-[#4F5866]">Public Agent Card discovery checks, validator results, and publisher declarations from the a2acards directory.</p>
      <dl class="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-[#4F5866]">
        <div><dt class="font-medium text-[#111418]">Crawl snapshot</dt><dd>${renderTime(stats.lastCrawledAt)}</dd></div>
        <div><dt class="font-medium text-[#111418]">Discovery checks recorded</dt><dd>${measurementWindow(discovery)}</dd></div>
      </dl>
    </div>

    <dl class="grid grid-cols-2 gap-3 md:grid-cols-4">
      ${renderMetric("Indexed Agent Cards", stats.total, "Crawled and curated entries")}
      ${renderMetric("v1.0 validator passes", stats.v1Compliant, indexDenominator)}
      ${renderMetric("Reachable discovery URLs", discovery.reachable, discoveryDenominator)}
      ${renderMetric("Unreachable discovery URLs", discovery.unreachable, discoveryDenominator)}
    </dl>

    <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5">
      <h2 class="text-[16px] font-semibold text-[#111418]">How the figures were measured</h2>
      <ul class="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-[#4F5866]">
        <li>The discovery sample includes indexed crawled entries with timestamped check results. A reachable result means the crawler received recognizable Agent Card JSON and accepted the card for indexing. Failed repeat checks can remain in the index as unreachable.</li>
        <li>Discovery response time runs from the HTTP GET request to receipt of the response headers. It measures the URL that publishes the Agent Card.</li>
        <li>The <a href="/validator/" class="text-[#0A7C59] hover:underline">v1.0 validator</a> checks Agent Card JSON fields. Bindings and capabilities describe publisher declarations. A card can declare more than one binding.</li>
      </ul>
      <p class="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
        <a href="/registry/summary.json" class="font-medium text-[#0A7C59] hover:underline">Registry summary JSON</a>
        <a href="/registry/index.json" class="font-medium text-[#0A7C59] hover:underline">Full registry JSON with recorded checks</a>
        <a href="/reports/" class="font-medium text-[#0A7C59] hover:underline">Monthly ecosystem reports</a>
      </p>
    </section>

    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5">
        <h2 class="text-[16px] font-semibold text-[#111418]">Declared protocol bindings</h2>
        <dl class="space-y-2">${renderBreakdown(declaredBindings, stats.total, escapeHtml)}</dl>
      </section>
      <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5">
        <h2 class="text-[16px] font-semibold text-[#111418]">Indexed Agent Cards by category</h2>
        <dl class="space-y-2">${renderBreakdown(stats.byCategory, stats.total, renderCategory)}</dl>
      </section>
    </div>

    <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5">
      <h2 class="text-[16px] font-semibold text-[#111418]">Card format and capability declarations</h2>
      <dl class="grid gap-3 sm:grid-cols-2">
        ${renderMetric("Legacy v0.3 card shape", stats.legacyV03, indexDenominator)}
        ${renderMetric("Mixed legacy and v1.0 fields", stats.mixed, indexDenominator)}
        ${renderMetric("Cards declaring streaming", stats.streamingCount, indexDenominator)}
        ${renderMetric("Cards declaring push notifications", stats.pushCount, indexDenominator)}
      </dl>
    </section>

    <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5">
      <h2 class="text-[16px] font-semibold text-[#111418]">Fastest observed Agent Card discovery URLs</h2>
      ${renderFastestTable(entries, discovery)}
    </section>

    <section class="space-y-3 rounded-lg border border-[#E2E6EC] bg-white p-5" aria-labelledby="cite-report">
      <h2 id="cite-report" class="text-[16px] font-semibold text-[#111418]">Cite this report</h2>
      <p class="text-[14px] leading-relaxed text-[#4F5866]">You can quote these figures with a link to this page. The numbers change after each crawl, so include the snapshot date.</p>
      <pre class="overflow-x-auto rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-3 font-mono text-[12px] leading-relaxed text-[#111418]">${escapeHtml(citationText(stats))}</pre>
    </section>
  </main>`;
}
