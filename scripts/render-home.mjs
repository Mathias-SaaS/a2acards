import { CORE_PROTOCOL_BINDINGS } from "../src/lib/a2a-validator.js";
import { safeDisplayText } from "../src/lib/publisher-data.js";

export const CATEGORY_SLUGS = {
  "Coding & Dev": "coding-dev",
  "Data & Research": "data-research",
  "Finance & Ops": "finance-ops",
  "Travel & Commerce": "travel-commerce",
  Enterprise: "enterprise",
  "Creative & Media": "creative-media",
};

const countFormat = new Intl.NumberFormat("en-US");
export function escapeHtml(value) {
  return safeDisplayText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderLastCrawl(lastCrawledAt) {
  const date = new Date(lastCrawledAt ?? "");
  if (Number.isNaN(date.getTime())) return "not yet crawled";
  const iso = date.toISOString();
  return `<time datetime="${iso}">${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC</time>`;
}

const BINDING_LABELS = { JSONRPC: "JSON-RPC", "HTTP+JSON": "HTTP+JSON", GRPC: "gRPC" };

function renderBindingBars(stats, total) {
  const counts = stats.byDeclaredBinding ?? stats.byBinding ?? {};
  return CORE_PROTOCOL_BINDINGS.map((binding) => {
    const count = counts[binding] ?? 0;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    return `<li><span class="home-bar-label">${escapeHtml(BINDING_LABELS[binding] ?? binding)}</span><span class="home-bar" aria-hidden="true"><span style="width: ${pct}%"></span></span><span class="home-bar-count">${countFormat.format(count)}</span></li>`;
  }).join("");
}

function renderCategoryLinks(byCategory) {
  return Object.entries(CATEGORY_SLUGS)
    .map(([category, slug]) => {
      const count = byCategory?.[category] ?? 0;
      return `<a href="/categories/${slug}/">${escapeHtml(category.toLowerCase())}</a> <span class="home-count">${countFormat.format(count)}</span>`;
    })
    .join(" · ");
}

/** Up to `limit` reachable v1.0 agents, taken round-robin across categories. */
export function pickFeaturedAgents(entries, limit = 8) {
  const candidates = entries.filter(
    (entry) =>
      entry.source === "crawled" &&
      entry.v1Valid &&
      entry.health?.status === "online" &&
      typeof entry.slug === "string" &&
      /^[a-z0-9][a-z0-9-]*$/.test(entry.slug)
  );
  const queues = Object.keys(CATEGORY_SLUGS).map((category) =>
    candidates.filter((entry) => entry.category === category)
  );
  const picked = [];
  for (let round = 0; picked.length < limit && queues.some((q) => q.length > round); round += 1) {
    for (const queue of queues) {
      if (picked.length < limit && queue[round]) picked.push(queue[round]);
    }
  }
  return picked;
}

function renderAgentRows(entries) {
  const featured = pickFeaturedAgents(entries);
  if (featured.length === 0) {
    return '<tr><td colspan="6" class="home-empty">No agents pass the checks yet.</td></tr>';
  }
  return featured
    .map((entry) => {
      const bindings = (entry.bindings ?? [])
        .filter((binding) => CORE_PROTOCOL_BINDINGS.includes(binding))
        .map((binding) => BINDING_LABELS[binding] ?? binding);
      const latency = Number.isFinite(entry.health?.latencyMs) ? `${countFormat.format(entry.health.latencyMs)} ms` : "n/a";
      return `<tr>
          <th scope="row"><a href="/cards/${encodeURIComponent(entry.slug)}/">${escapeHtml(entry.name)}</a></th>
          <td>${escapeHtml(entry.category)}</td>
          <td class="home-mono">${escapeHtml(bindings.join(", ") || "n/a")}</td>
          <td class="home-mono">${countFormat.format(entry.skillCount ?? 0)}</td>
          <td class="home-mono"><!-- seo:volatile -->${latency}<!-- /seo:volatile --></td>
          <td class="home-mono home-accent">v1.0 ✓</td>
        </tr>`;
    })
    .join("\n");
}

function renderLatestNews(articles) {
  if (!articles?.length) {
    return '<p class="home-empty">Daily A2A and agent news starts here soon. <a href="/news/feed.xml">Follow the RSS feed</a>.</p>';
  }
  return `<ol class="home-news" role="list">${articles
    .slice(0, 4)
    .map(
      (article) => `<li><time datetime="${escapeHtml(article.date)}">${escapeHtml(article.date)}</time><a href="/news/${encodeURIComponent(article.slug)}/">${escapeHtml(article.title)}</a></li>`
    )
    .join("")}</ol>`;
}

function renderLearnGuides(guides) {
  return (guides ?? [])
    .slice(0, 8)
    .map(
      (guide, index) => `<li><span class="home-step">${String(index + 1).padStart(2, "0")}</span><a href="/guides/${encodeURIComponent(guide.slug)}/">${escapeHtml(guide.navTitle || guide.title)}</a></li>`
    )
    .join("");
}

export function renderHome(template, { total = 0, stats = {}, entries = [], articles = [], guides = [] }) {
  const values = {
    card_count: countFormat.format(total),
    v1_count: countFormat.format(stats.v1Compliant ?? 0),
    // Measured discovery checks only: stats.online also counts entries never checked.
    reachable_count: countFormat.format(stats.discovery?.reachable ?? 0),
    last_crawl: renderLastCrawl(stats.lastCrawledAt),
    binding_bars: renderBindingBars(stats, total),
    category_links: renderCategoryLinks(stats.byCategory),
    agent_rows: renderAgentRows(entries),
    latest_news: renderLatestNews(articles),
    learn_guides: renderLearnGuides(guides),
  };

  return template.replace(/\{\{([a-z0-9_]+)\}\}/g, (token, key) =>
    Object.hasOwn(values, key) ? values[key] : token
  );
}
