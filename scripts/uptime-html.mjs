import { escapeHtml as esc } from "./render-home.mjs";
import { addDays, describeUptime, formatUptimePercent } from "../src/lib/uptime.js";

// Class names are written out in full so Tailwind finds them in this file.
const DAY_CLASS = {
  1: "h-6 flex-1 rounded-[2px] bg-[#10B981]",
  0: "h-6 flex-1 rounded-[2px] bg-[#EF4444]",
  ".": "h-6 flex-1 rounded-[2px] bg-[#E2E6EC]",
};
const DAY_LABEL = { 1: "Agent Card fetched", 0: "fetch failed", ".": "not checked" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(date) {
  const [, month, day] = date.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

const NOTE =
  "Each daily crawl tries to fetch this listing's Agent Card from its discovery URL. Uptime is the share of checked days on which that worked. It does not call the agent's own endpoints.";

/**
 * Card page section for 30-day Agent Card reachability. Everything that
 * changes from crawl to crawl sits inside seo:volatile markers so it does not
 * count as a content change for sitemap dates or IndexNow.
 */
export function renderUptimeSection(entry) {
  if (entry.source !== "crawled") return "";
  const uptime = entry.uptime;
  const heading = `<h2 class="text-[14px] font-semibold text-[#111418]">Uptime, last 30 days</h2>`;

  if (!uptime) {
    return `<section id="uptime" class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            ${heading}
            <p class="text-[13px] text-[#4F5866]">Not tracked yet. History starts with the next daily crawl.</p>
            <p class="text-[12px] text-[#6B7482]">${NOTE}</p>
          </section>`;
  }

  const counts = { 1: 0, 0: 0, ".": 0 };
  const cells = [...uptime.days]
    .map((ch, i) => {
      counts[ch] += 1;
      const date = addDays(uptime.startDate, i);
      return `<span class="${DAY_CLASS[ch]}" title="${esc(`${date}: ${DAY_LABEL[ch]}`)}"></span>`;
    })
    .join("");
  const stripLabel = `Daily checks from ${uptime.startDate} to ${uptime.endDate}: ${counts[1]} fetched, ${counts[0]} failed, ${counts["."]} not checked.`;
  const headline = uptime.percent === null
    ? `<span class="font-mono text-[12px] text-[#6B7482]">Not enough data yet</span>`
    : `<span class="font-mono text-[20px] font-semibold text-[#111418]">${esc(formatUptimePercent(uptime.percent))}</span>`;

  return `<section id="uptime" class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              ${heading}
              <!-- seo:volatile -->${headline}<!-- /seo:volatile -->
            </div>
            <!-- seo:volatile --><div class="flex gap-[2px]" role="img" aria-label="${esc(stripLabel)}">${cells}</div>
            <div class="flex justify-between font-mono text-[11px] text-[#6B7482]"><span>${esc(shortDate(uptime.startDate))}</span><span>${esc(shortDate(uptime.endDate))} (UTC)</span></div>
            <p class="text-[13px] text-[#4F5866]">${esc(describeUptime(uptime))}</p><!-- /seo:volatile -->
            <p class="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#6B7482]"><span><span class="mr-1 inline-block h-2 w-2 rounded-[2px] bg-[#10B981]"></span>Fetched</span><span><span class="mr-1 inline-block h-2 w-2 rounded-[2px] bg-[#EF4444]"></span>Failed</span><span><span class="mr-1 inline-block h-2 w-2 rounded-[2px] bg-[#E2E6EC]"></span>No check</span></p>
            <p class="text-[12px] text-[#6B7482]">${NOTE}</p>
          </section>`;
}
