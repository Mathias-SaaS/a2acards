import fs from "node:fs";
import { homeRedirectScript } from "./home-redirect.mjs";
import path from "node:path";
import { extractInterfaces, validateAgentCard } from "../src/lib/a2a-validator.js";
import { buildConnectSnippets, connectNotice } from "../src/lib/connect-snippets.js";
import { safeHttpUrl } from "../src/lib/listing-trust.js";
import { CATEGORY_SLUGS, escapeHtml as esc } from "./render-home.mjs";
import { cardFacts, cardJsonLd, cardMeta, cardSummarySentences } from "./card-seo.mjs";
import { renderUptimeSection } from "./uptime-html.mjs";
import { INDEXNOW_KEY, SITE_ORIGIN, writeSeoIndex } from "./seo-index.mjs";
import { SITE_FOOTER_LINKS, SITE_NAV } from "../src/lib/site-nav.js";
import { GOOGLE_FONTS_URL } from "../src/lib/site-fonts.js";
import { publisherSkills, safeDisplayText } from "../src/lib/publisher-data.js";
import { renderHome } from "./render-home.mjs";
import { renderStudioMarkdown, renderStudioPage } from "./render-studio.mjs";
import { renderStatsContent } from "./stats-report.mjs";
import {
  renderCardMarkdown,
  renderCategoryMarkdown,
  renderGuideMarkdown,
  renderLlmsFullTxt,
  renderLlmsMarkdownSection,
} from "./agent-access.mjs";
import { VALIDATOR_RULE_GROUPS, VALIDATOR_RULES, validatorRulePath } from "../src/lib/validator-rules.js";
import {
  articleJsonLd,
  loadArticles,
  renderArticleContent,
  renderArticleMarkdown,
  renderLlmsNewsSection,
  renderNewsIndexContent,
  renderNewsJson,
  renderRssFeed,
} from "./news.mjs";
import { loadReports } from "./ecosystem-report.mjs";
import {
  renderLlmsReportsSection,
  renderReportContent,
  renderReportMarkdown,
  renderReportsIndexContent,
  reportJsonLd,
  reportPath,
  reportSummary,
  reportTitle,
} from "./report-render.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");
const distDir = path.join(rootDir, "dist");
const generatedDir = path.join(rootDir, "src", "generated");

const PAGE_SIZE = 24;
const guidesDir = path.join(rootDir, "src", "content", "guides");
const guideCatalog = JSON.parse(fs.readFileSync(path.join(guidesDir, "guides.json"), "utf8"));
const guides = guideCatalog.guides;
const guideSections = guideCatalog.sections;

/** The local Vite stylesheet in the built entry HTML (not the web-font link). */
function findCssHref(indexHtml) {
  for (const [tag] of indexHtml.matchAll(/<link\b[^>]*>/g)) {
    if (!/\brel="stylesheet"/.test(tag)) continue;
    const href = tag.match(/\bhref="(\/assets\/[^"]+\.css)"/);
    if (href) return href[1];
  }
  return "";
}

function bindingChipHtml(binding) {
  let cls = "bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]";
  if (binding === "JSONRPC") cls = "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]";
  else if (binding === "HTTP+JSON") cls = "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]";
  else if (binding === "GRPC") cls = "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]";
  return `<span title="${esc(binding)}" class="inline-block max-w-[240px] truncate rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium leading-4 ${cls}">${esc(binding)}</span>`;
}

const FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="${esc(GOOGLE_FONTS_URL)}" />`;

function specBadgeLabel(entry) {
  if (entry.mcpUrl) return "MCP only";
  if (entry.v1Valid) return "v1.0";
  if (entry.specVersion === "0.3-legacy") return "v0.3";
  return entry.specVersion === "mixed" ? "mixed" : "Not v1.0";
}

function listStatusBadgesHtml(entry) {
  const valid = entry.v1Valid && !entry.mcpUrl;
  const spec = `<span class="rounded border px-1.5 py-0.5 font-mono text-[11px] ${
    valid ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
  }">${esc(specBadgeLabel(entry))}</span>`;
  const status = entry.trust?.discovery.status;
  const discovery = status === "reachable"
    ? `<span title="Discovery URL answered on the latest crawl" class="font-mono text-[11px] text-[#0A7C59]">Discovery reachable</span>`
    : status === "unreachable"
      ? `<span class="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[10px] text-[#6B7482]">Discovery fetch failed</span>`
      : "";
  // Crawl results change daily, so keep them out of the IndexNow content hash.
  return `${spec}<!-- seo:volatile -->${discovery}<!-- /seo:volatile -->`;
}

function renderSharedHeader(totalCards, activePath) {
  const nav = SITE_NAV.map((item) => {
    const active = activePath === item.key || (item.key === "directory" && activePath === "category");
    const count = item.key === "directory" && activePath !== "home"
      ? ` <span class="site-nav-count">${esc(totalCards)}</span>`
      : "";
    return `<a href="${item.href}"${active ? ' aria-current="page"' : ""}>${esc(item.label)}${count}</a>`;
  }).join("");
  return `<header class="site-header">
    <div class="site-header-inner">
      <a href="/" class="site-logo"${activePath === "home" ? ' aria-current="page"' : ""}>a2acards<span>_</span></a>
      <nav class="site-nav" aria-label="Primary">${nav}</nav>
      <div class="site-actions">
        <a href="/registry/index.json" class="site-chip">index.json</a>
        <a href="https://github.com/stliu/a2acards" target="_blank" rel="noreferrer" class="site-chip">github</a>
      </div>
    </div>
  </header>`;
}

function renderSharedFooter() {
  const links = SITE_FOOTER_LINKS.map(
    (link) => `<a href="${link.href}"${link.external ? ' target="_blank" rel="noreferrer"' : ""}>${esc(link.label)}</a>`
  ).join("");
  return `<footer class="site-footer">
    <div class="site-footer-inner"><a href="/" class="site-footer-name">a2acards.com</a>${links}</div>
  </footer>`;
}

function renderPageLayout(totalCards, activePath, mainHtml) {
  return `<div class="flex min-h-screen flex-col">
    ${renderSharedHeader(totalCards, activePath)}
    ${mainHtml}
    ${renderSharedFooter(activePath)}
    </div>`;
}

function markdownAlternate(href) {
  return `<link rel="alternate" type="text/markdown" href="${esc(href)}" title="Markdown version" />`;
}

function renderStaticShell({ title, description, canonicalUrl, cssHref, jsonLd, headHtml = "", bodyHtml }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    ${canonicalUrl ? `<link rel="canonical" href="${esc(canonicalUrl)}" />` : ""}
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta property="og:site_name" content="a2acards.com" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    ${canonicalUrl ? `<meta property="og:url" content="${esc(canonicalUrl)}" />` : ""}
    <meta property="og:image" content="${SITE_ORIGIN}/og-card.svg" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    ${FONT_LINKS}
    ${cssHref ? `<link rel="stylesheet" href="${esc(cssHref)}" />` : ""}
    ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
    ${headHtml}
  </head>
  <body class="antialiased">
    ${bodyHtml}
  </body>
</html>\n`;
}

const linkClass = "font-medium text-[#176345] underline underline-offset-2";

function formatGuideDate(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

function guideSectionTitle(sectionId) {
  return guideSections.find((section) => section.id === sectionId)?.title ?? "Guides";
}

function guideJsonLd(guide, canonicalUrl) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${canonicalUrl}#article`,
        headline: guide.title,
        description: guide.description,
        url: canonicalUrl,
        mainEntityOfPage: canonicalUrl,
        datePublished: guide.datePublished,
        dateModified: guide.dateModified,
        inLanguage: "en",
        keywords: (guide.keywords || []).join(", "),
        articleSection: guideSectionTitle(guide.section),
        isPartOf: { "@type": "CollectionPage", "@id": `${SITE_ORIGIN}/guides/`, name: "Learn A2A" },
        about: { "@type": "Thing", name: "Agent2Agent (A2A) protocol", sameAs: "https://a2a-protocol.org/" },
        author: { "@type": "Organization", name: "a2acards.com", url: `${SITE_ORIGIN}/` },
        publisher: { "@type": "Organization", name: "a2acards.com", url: `${SITE_ORIGIN}/`, logo: { "@type": "ImageObject", url: `${SITE_ORIGIN}/favicon.svg` } },
        image: `${SITE_ORIGIN}/og-card.svg`,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
          { "@type": "ListItem", position: 2, name: "Learn A2A", item: `${SITE_ORIGIN}/guides/` },
          { "@type": "ListItem", position: 3, name: guide.navTitle || guide.title, item: canonicalUrl },
        ],
      },
    ],
  };
}

function renderGuideBreadcrumb(guide) {
  return `<nav aria-label="Breadcrumb" class="mx-auto mb-6 max-w-3xl text-[13px] text-[#6B7482]">
        <ol class="flex flex-wrap items-center gap-1.5">
          <li><a href="/" class="hover:text-[#111418] hover:underline">Home</a></li>
          <li aria-hidden="true">/</li>
          <li><a href="/guides/" class="hover:text-[#111418] hover:underline">Learn A2A</a></li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" class="text-[#111418]">${esc(guide.navTitle || guide.title)}</li>
        </ol>
      </nav>`;
}

function renderGuideFooter(guide, previous, next) {
  const updated = `<p class="text-[13px] text-[#6B7482]">Last updated <time datetime="${esc(guide.dateModified)}">${esc(formatGuideDate(guide.dateModified))}</time>. Checked against the <a class="${linkClass}" href="https://a2a-protocol.org/latest/specification/">A2A v1.0 specification</a>.</p>`;
  const pager = [
    previous
      ? `<a href="/guides/${esc(previous.slug)}/" class="block rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#98A2B3]"><span class="block text-[12px] text-[#6B7482]">Previous</span><span class="mt-1 block text-sm font-medium text-[#111418]">${esc(previous.navTitle || previous.title)}</span></a>`
      : "<span></span>",
    next
      ? `<a href="/guides/${esc(next.slug)}/" class="block rounded-lg border border-[#E2E6EC] bg-white p-4 text-right hover:border-[#98A2B3]"><span class="block text-[12px] text-[#6B7482]">Next</span><span class="mt-1 block text-sm font-medium text-[#111418]">${esc(next.navTitle || next.title)}</span></a>`
      : "<span></span>",
  ].join("\n          ");
  return `<footer class="mx-auto mt-10 max-w-3xl space-y-4 border-t border-[#E2E6EC] pt-6">
        ${updated}
        <nav aria-label="More guides" class="grid gap-3 sm:grid-cols-2">
          ${pager}
        </nav>
        <p class="text-[13px] text-[#6B7482]"><a class="${linkClass}" href="/guides/">All A2A guides</a> · <a class="${linkClass}" href="/validator/">Validate an Agent Card</a> · <a class="${linkClass}" href="/directory/">Browse public agents</a></p>
      </footer>`;
}

function renderGuidesHub(totalCards, cssHref) {
  const canonicalUrl = `${SITE_ORIGIN}/guides/`;
  const title = "Learn A2A: technical guides to the Agent2Agent protocol";
  const description = "Technical guides to the A2A protocol: how it works, Agent Card fields and examples, tasks and messages, JSON-RPC, gRPC and HTTP+JSON, security, signing, and SDKs.";
  const sectionsHtml = guideSections
    .map((section) => {
      const items = guides.filter((guide) => guide.section === section.id);
      if (!items.length) return "";
      return `<section class="space-y-3" aria-labelledby="section-${esc(section.id)}">
          <h2 id="section-${esc(section.id)}" class="text-xl font-semibold text-[#111418]">${esc(section.title)}</h2>
          <ul class="grid gap-3 sm:grid-cols-2">
            ${items
              .map(
                (guide) => `<li><a href="/guides/${esc(guide.slug)}/" class="block h-full rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#98A2B3]">
              <span class="block text-[15px] font-semibold text-[#111418]">${esc(guide.title)}</span>
              <span class="mt-1.5 block text-[13px] leading-relaxed text-[#4F5866]">${esc(guide.description)}</span>
            </a></li>`
              )
              .join("\n            ")}
          </ul>
        </section>`;
    })
    .join("\n        ");
  const orderedGuides = guideSections.flatMap((section) => guides.filter((guide) => guide.section === section.id));
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": canonicalUrl,
        name: "Learn A2A",
        headline: title,
        description,
        url: canonicalUrl,
        inLanguage: "en",
        about: { "@type": "Thing", name: "Agent2Agent (A2A) protocol", sameAs: "https://a2a-protocol.org/" },
        mainEntity: {
          "@type": "ItemList",
          itemListElement: orderedGuides.map((guide, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: `${SITE_ORIGIN}/guides/${guide.slug}/`,
            name: guide.title,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
          { "@type": "ListItem", position: 2, name: "Learn A2A", item: canonicalUrl },
        ],
      },
    ],
  };
  return renderStaticShell({
    title: `${title} | a2acards.com`,
    description,
    canonicalUrl,
    cssHref,
    jsonLd,
    bodyHtml: renderPageLayout(totalCards, "guide", `<main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      <div class="mx-auto max-w-3xl space-y-8">
        <header class="space-y-3 border-b border-[#E2E6EC] pb-6">
          <h1 class="text-3xl font-semibold leading-tight text-[#111418] sm:text-4xl">Learn A2A</h1>
          <p class="text-base leading-relaxed text-[#4F5866]">Technical guides to the Agent2Agent (A2A) protocol, written against the v1.0 specification. Start with <a class="${linkClass}" href="/guides/what-is-a2a/">what A2A is</a>, then go deeper into Agent Cards, the protocol bindings, security, and the SDKs.</p>
        </header>
        ${sectionsHtml}
        <p class="text-[13px] text-[#6B7482]">Have a card to check? Use the <a class="${linkClass}" href="/validator/">A2A v1.0 validator</a> or browse <a class="${linkClass}" href="/directory/">public Agent Cards</a> for real examples.</p>
      </div>
    </main>`),
  });
}

function renderListingTrust(trust) {
  const discoveryLabels = {
    reachable: "Fetch succeeded",
    unreachable: "Fetch failed",
    not_checked: "Not checked",
  };
  const schemaLabels = {
    valid: "Passes v1.0 schema checks",
    invalid: "Does not pass v1.0 schema checks",
    not_applicable: "Not applicable for MCP listings",
  };
  const firstParty = trust.listing === "first_party";

  return `<div class="space-y-3 rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-3.5 text-[13px] leading-relaxed text-[#4F5866]">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h3 class="font-semibold text-[#111418]">Before connecting</h3>
      <a href="${esc(trust.reportUrl)}" class="font-medium text-[#0A7C59] underline underline-offset-2">Report this listing</a>
    </div>
    <p>${firstParty ? "Your client sends request data to the listed endpoints." : "Your client can send prompts, files, or credentials to these third-party endpoints."} Discovery and schema checks cover the listing document only.</p>
    <dl class="grid gap-2 sm:grid-cols-2">
      <div><dt class="font-medium text-[#111418]">Listing</dt><dd>${firstParty ? "First-party listing" : "Community listing"}</dd></div>
      <div><dt class="font-medium text-[#111418]">Endpoint ownership</dt><dd>Not verified</dd></div>
      <div><dt class="font-medium text-[#111418]">Discovery check</dt><dd>${discoveryLabels[trust.discovery.status]}<!-- seo:volatile -->${trust.discovery.checkedAt ? ` · <time datetime="${esc(trust.discovery.checkedAt)}">${esc(trust.discovery.checkedAt.slice(0, 10))} UTC</time>` : ""}<!-- /seo:volatile --></dd></div>
      <div><dt class="font-medium text-[#111418]">A2A v1.0 schema</dt><dd>${schemaLabels[trust.a2aSchema]}</dd></div>
      <div class="sm:col-span-2"><dt class="font-medium text-[#111418]">Endpoint hosts</dt><dd>${trust.endpointHosts.length ? trust.endpointHosts.map((host) => `<code class="break-all" dir="ltr">${esc(host)}</code>`).join(", ") : "Unavailable"}</dd></div>
    </dl>
  </div>`;
}

const COPY_BUTTON_SCRIPT = `<script>
document.addEventListener("click", async (event) => {
  const button = event.target instanceof Element ? event.target.closest("[data-copy-target]") : null;
  if (!button) return;
  const source = document.getElementById(button.getAttribute("data-copy-target"));
  if (!source || !navigator.clipboard) return;
  await navigator.clipboard.writeText(source.textContent);
  const label = button.textContent;
  button.textContent = "Copied";
  setTimeout(() => { button.textContent = label; }, 1500);
});
</script>`;

function renderConnectSection(entry) {
  const result = buildConnectSnippets(entry);
  const { snippets } = result;
  if (snippets.length === 0) return "";
  const note = esc(connectNotice(result));
  return `<section id="connect" class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">Connect to this agent</h2>
            <p class="text-[13px] leading-relaxed text-[#4F5866]">${note}</p>
            ${snippets
              .map(
                (snippet) => `<div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-[12px] font-medium text-[#111418]">${esc(snippet.label)}</h3>
                <div class="flex items-center gap-2">
                  ${snippet.id === "discovery" ? "" : `<span class="text-[11px] text-[#9A6700]">Unverified endpoint</span>`}
                  <button type="button" data-copy-target="snippet-${snippet.id}" class="rounded border border-[#D0D5DD] bg-white px-2 py-0.5 text-[11px] font-medium text-[#111418] hover:border-[#98A2B3]">Copy</button>
                </div>
              </div>
              <pre tabindex="0" aria-label="${esc(snippet.label)} example" class="overflow-x-auto rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-3 font-mono text-[12px] leading-relaxed text-[#111418]"><code id="snippet-${snippet.id}" class="language-${snippet.language}">${esc(snippet.code)}</code></pre>
            </div>`,
              )
              .join("")}
            <p class="text-[12px] text-[#6B7482]">How each binding maps the methods: <a href="/guides/a2a-protocol-bindings/" class="text-[#0A7C59] hover:underline">A2A protocol bindings</a>. For a Python client that resolves the card first: <a href="/guides/a2a-card-resolver/" class="text-[#0A7C59] hover:underline">A2ACardResolver guide</a>.</p>
          </section>`;
}

export function renderCardPage(entry, related, totalCards, cssHref) {
  const { card } = entry;
  const interfaces = entry.mcpUrl
    ? [{ url: entry.mcpUrl, protocolBinding: "Streamable HTTP" }]
    : extractInterfaces(card);
  const validation = entry.mcpUrl ? null : validateAgentCard(card);
  const skills = publisherSkills(card);
  const catSlug = CATEGORY_SLUGS[entry.category] || "enterprise";
  const canonicalUrl = `${SITE_ORIGIN}/cards/${entry.slug}/`;
  const providerUrl = safeHttpUrl(card.provider?.url);
  const discoveryUrl = safeHttpUrl(entry.cardUrl);
  const org =
    (typeof card.provider?.organization === "string" && card.provider.organization.trim()) ||
    (() => {
      try {
        return new URL(entry.cardUrl).hostname.replace(/^www\./, "");
      } catch {
        return entry.slug;
      }
    })();

  const cardLabel = entry.mcpUrl ? "MCP-only discovery listing" : "A2A Agent Card";
  const facts = cardFacts(entry, validation);
  const { title, description } = cardMeta(facts, card.description);
  const badgeMd = `[![${cardLabel}](${SITE_ORIGIN}/badges/${entry.slug}.svg)](${canonicalUrl})`;
  const badgeHtml = `<a href="${canonicalUrl}"><img src="${SITE_ORIGIN}/badges/${entry.slug}.svg" alt="${cardLabel}" height="20"></a>`;
  const formattedJson = JSON.stringify(card, null, 2);

  const jsonLd = cardJsonLd({
    entry,
    facts,
    canonicalUrl,
    title,
    description,
    categoryName: entry.category,
    categoryUrl: `${SITE_ORIGIN}/categories/${catSlug}/`,
    providerUrl,
    orgName: org,
  });

  const discoveryStatus = entry.trust.discovery.status;
  const specBadge = entry.v1Valid && !entry.mcpUrl
    ? `<span class="inline-flex h-5 items-center rounded border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 font-mono text-[11px] font-medium text-[#047857]">A2A v1.0 Valid</span>`
    : `<span class="inline-flex h-5 items-center rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 font-mono text-[11px] font-medium text-[#B45309]">${entry.mcpUrl ? "MCP only" : esc(entry.specVersion || "v0.3")}</span>`;

  const healthBadge = discoveryStatus === "reachable"
    ? `<span class="inline-flex h-5 items-center rounded border border-[#A7F3D0] bg-[#ECFDF5] px-1.5 font-mono text-[11px] font-medium text-[#0A7C59]">Discovery reachable<!-- seo:volatile -->${Number.isFinite(entry.health.latencyMs) ? ` · ${esc(entry.health.latencyMs)} ms` : ""}<!-- /seo:volatile --></span>`
    : `<span class="inline-flex h-5 items-center rounded border border-[#E2E6EC] bg-[#F1F3F6] px-1.5 font-mono text-[11px] font-medium text-[#6B7482]">${discoveryStatus === "unreachable" ? "Discovery fetch failed" : "Discovery not checked"}</span>`;
  const authenticationNote = entry.mcpUrl
    ? "MCP authentication requirements are unknown."
    : card.securitySchemes && Object.keys(card.securitySchemes).length > 0
      ? "See the authentication schemes declared by the publisher in the Agent Card."
      : "No A2A authentication schemes declared. Endpoint requirements are unknown.";

  const bodyHtml = `
    ${renderSharedHeader(totalCards, "directory")}
    <main class="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <nav class="flex flex-wrap items-center gap-2 text-[12px] text-[#6B7482]" aria-label="Breadcrumb">
        <a href="/directory/" class="hover:text-[#111418] hover:underline">Directory</a>
        <span>/</span>
        <a href="/categories/${catSlug}/" class="hover:text-[#111418] hover:underline">${esc(entry.category)}</a>
        <span>/</span>
        <span class="font-mono text-[#111418]">${esc(entry.slug)}</span>
      </nav>

      <section class="rounded-lg border border-[#E2E6EC] bg-white p-5 sm:p-6 space-y-4">
        <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div class="space-y-2 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              ${healthBadge}
              ${specBadge}
              <a href="/categories/${catSlug}/" class="rounded bg-[#F1F3F6] px-2 py-0.5 text-[11px] font-medium text-[#4F5866] hover:text-[#111418]">${esc(entry.category)}</a>
              <span class="font-mono text-[11px] text-[#6B7482]">v${esc(card.version || "1.0.0")}</span>
            </div>
            <h1 class="text-[24px] font-semibold text-[#111418]">${esc(card.name)}</h1>
            <p class="text-[13px] text-[#6B7482]">
              ${typeof card.provider?.organization === "string" && card.provider.organization.trim() ? "Declared publisher" : "Discovery host"} <span class="font-medium text-[#111418]">${esc(org)}</span>
              ${providerUrl ? ` · <a href="${esc(providerUrl)}" target="_blank" rel="noreferrer" class="text-[#0A7C59] hover:underline">${esc(new URL(providerUrl).host)}</a>` : ""}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <a href="/directory/?card=${encodeURIComponent(entry.slug)}" class="inline-flex h-8 items-center rounded-md border border-[#D0D5DD] bg-white px-3 text-[12px] font-medium text-[#111418] hover:border-[#98A2B3]">Open Interactive Inspector</a>
            <a href="/registry/cards/${encodeURIComponent(entry.slug)}.json" class="inline-flex h-8 items-center rounded-md bg-[#111418] px-3 font-mono text-[12px] font-medium text-white hover:bg-[#272D36]">Download JSON</a>
          </div>
        </div>

        <p class="text-[14px] leading-relaxed text-[#2C333F]">${esc(card.description)}</p>

        <div class="space-y-1.5 rounded-md border border-[#EEF0F4] bg-[#F7F8FA] px-4 py-3">
          <h2 class="text-[11px] font-semibold uppercase text-[#6B7482]">At a glance</h2>
          <p class="text-[13px] leading-relaxed text-[#4F5866]">${esc(cardSummarySentences(facts).join(" "))}</p>
        </div>

        <div class="space-y-2 pt-2 border-t border-[#EEF0F4]">
          <div class="text-[11px] font-semibold uppercase text-[#6B7482]">Well-Known Discovery URI</div>
          <div class="rounded-md border border-[#E2E6EC] bg-[#F7F8FA] px-3 py-2 font-mono text-[12px] break-all text-[#111418]">
            ${discoveryUrl ? `<a href="${esc(discoveryUrl)}" target="_blank" rel="noreferrer" class="hover:text-[#0A7C59] hover:underline">${esc(discoveryUrl)}</a>` : esc(entry.cardUrl)}
          </div>
        </div>
      </section>

      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div class="space-y-6 lg:col-span-8">
          <section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">${entry.mcpUrl ? "MCP Endpoint" : "Supported Interfaces"}</h2>
            ${renderListingTrust(entry.trust)}
            <div class="overflow-x-auto rounded-md border border-[#E2E6EC]">
              <table class="w-full border-collapse text-left text-[12px]">
                <thead class="border-b border-[#E2E6EC] bg-[#F7F8FA] text-[#6B7482]">
                  <tr>
                    <th class="px-3 py-2 font-medium">#</th>
                    <th class="px-3 py-2 font-medium">${entry.mcpUrl ? "Transport" : "Binding"}</th>
                    ${entry.mcpUrl ? "" : '<th class="px-3 py-2 font-medium">Protocol</th>'}
                    <th class="px-3 py-2 font-medium">Endpoint URL</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#EEF0F4]">
                  ${interfaces
                    .map(
                      (iface, i) => `<tr>
                    <td class="px-3 py-2 font-mono text-[#6B7482]">${i + 1}</td>
                    <td class="px-3 py-2">${bindingChipHtml(iface.protocolBinding)}</td>
                    ${entry.mcpUrl ? "" : `<td class="px-3 py-2 font-mono text-[#111418]">${esc(iface.protocolVersion)}</td>`}
                    <td class="px-3 py-2 font-mono break-all text-[#4F5866]" dir="ltr">${esc(iface.url)}</td>
                  </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
            <p class="text-[12px] text-[#4F5866]">${authenticationNote}</p>
          </section>

          ${renderConnectSection(entry)}

          <section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">Declared Skills (${skills.length})</h2>
            ${
              skills.length === 0
                ? `<p class="text-[13px] text-[#6B7482]">No skills declared in this Agent Card.</p>`
                : `<div class="divide-y divide-[#EEF0F4] rounded-md border border-[#E2E6EC]">
                ${skills
                  .map(
                    (skill) => `<div class="p-3.5 space-y-2">
                  <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 class="text-[14px] font-semibold text-[#111418]">${esc(safeDisplayText(skill.name) || safeDisplayText(skill.id))}</h3>
                    <code class="rounded bg-[#F1F3F6] px-1.5 py-0.5 text-[11px] text-[#4F5866]">${esc(skill.id || "")}</code>
                  </div>
                  <p class="text-[13px] leading-relaxed text-[#4F5866]">${esc(skill.description || "")}</p>
                  ${
                    Array.isArray(skill.tags) && skill.tags.length > 0
                      ? `<div class="flex flex-wrap gap-1.5">${skill.tags
                          .slice(0, 10)
                          .map((t) => `<span class="rounded bg-[#F7F8FA] px-1.5 py-0.5 font-mono text-[11px] text-[#4F5866]">#${esc(t)}</span>`)
                          .join("")}</div>`
                      : ""
                  }
                  ${
                    Array.isArray(skill.examples) && skill.examples.length > 0
                      ? `<ul class="space-y-1 pt-1">${skill.examples
                          .slice(0, 4)
                          .map((ex) => `<li class="rounded border border-[#EEF0F4] bg-[#F7F8FA] px-2.5 py-1.5 text-[12px] text-[#2C333F]">&ldquo;${esc(ex)}&rdquo;</li>`)
                          .join("")}</ul>`
                      : ""
                  }
                </div>`
                  )
                  .join("")}
              </div>`
            }
          </section>

          <section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">Raw agent-card.json</h2>
            <pre class="max-h-[480px] overflow-auto rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-4 font-mono text-[12px] leading-relaxed text-[#111418]">${esc(formattedJson)}</pre>
          </section>
        </div>

        <aside class="space-y-6 lg:col-span-4">
          ${renderUptimeSection(entry)}
          ${validation ? `<section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">A2A v1.0 Schema</h2>
            <div class="text-[13px] text-[#4F5866]">
              Detected schema: <code class="rounded bg-[#F1F3F6] px-1.5 py-0.5 text-[12px] text-[#111418]">${esc(validation.detectedVersion)}</code>
              · ${validation.errors.length} errors, ${validation.warnings.length} warnings
            </div>
            ${
              validation.errors.length + validation.warnings.length > 0
                ? `<ul class="space-y-1.5 text-[12px]">
                ${[...validation.errors, ...validation.warnings]
                  .slice(0, 6)
                  .map(
                    (issue) => `<li class="rounded border ${
                      issue.severity === "error"
                        ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                        : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                    } px-2.5 py-1.5"><code class="font-semibold">${esc(issue.path)}</code>: ${esc(issue.message)}${
                      validatorRulePath(issue.rule)
                        ? ` <a href="${validatorRulePath(issue.rule)}" class="whitespace-nowrap font-medium underline underline-offset-2">How to fix</a>`
                        : ""
                    }</li>`
                  )
                  .join("")}
              </ul>`
                : `<p class="rounded border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-[12px] text-[#065F46]">Passes all A2A v1.0 required schema checks with zero warnings.</p>`
            }
            <a href="/validator/" class="inline-flex text-[12px] font-medium text-[#0A7C59] hover:underline">Test in A2A v1.0 Validator →</a>
          </section>` : ""}

          <section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <h2 class="text-[14px] font-semibold text-[#111418]">README Badge</h2>
            <div>
              <img src="/badges/${encodeURIComponent(entry.slug)}.svg" alt="${esc(card.name)} ${cardLabel} badge" height="20" />
            </div>
            <p class="text-[12px] text-[#4F5866]">The badge shows what the latest crawl found: Unreachable if the discovery URL did not respond, MCP only for an MCP-only listing, and otherwise the card's A2A schema state (v1.0 Valid, Partial v1.0, or v0.3 Legacy). It links back to this page. Markdown:</p>
            <pre class="overflow-x-auto rounded border border-[#E2E6EC] bg-[#F7F8FA] p-2.5 font-mono text-[11px] text-[#111418]">${esc(badgeMd)}</pre>
            <p class="text-[12px] text-[#4F5866]">HTML:</p>
            <pre class="overflow-x-auto rounded border border-[#E2E6EC] bg-[#F7F8FA] p-2.5 font-mono text-[11px] text-[#111418]">${esc(badgeHtml)}</pre>
          </section>

          ${
            related.length > 0
              ? `<section class="rounded-lg border border-[#E2E6EC] bg-white p-5 space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="text-[14px] font-semibold text-[#111418]">More in ${esc(entry.category)}</h2>
              <a href="/categories/${catSlug}/" class="text-[12px] text-[#0A7C59] hover:underline">View all</a>
            </div>
            <ul class="divide-y divide-[#EEF0F4]">
              ${related
                .map(
                  (rel) => `<li class="py-2.5">
                <a href="/cards/${encodeURIComponent(rel.slug)}/" class="block group">
                  <div class="text-[13px] font-medium text-[#111418] group-hover:text-[#0A7C59]">${esc(rel.card.name)}</div>
                  <div class="mt-0.5 line-clamp-1 text-[12px] text-[#6B7482]">${esc(rel.card.description)}</div>
                </a>
              </li>`
                )
                .join("")}
            </ul>
          </section>`
              : ""
          }
        </aside>
      </div>
    </main>
    ${renderSharedFooter()}
    ${COPY_BUTTON_SCRIPT}
  `;

  const headHtml = markdownAlternate(`/cards/${encodeURIComponent(entry.slug)}.md`);
  return renderStaticShell({ title, description, canonicalUrl, cssHref, jsonLd, headHtml, bodyHtml });
}

function collectRuleHits(entries) {
  const hits = new Map(VALIDATOR_RULES.map((rule) => [rule.id, []]));
  let checked = 0;
  for (const entry of entries) {
    if (entry.mcpUrl || !entry.card) continue;
    checked += 1;
    const result = validateAgentCard(entry.card);
    const seen = new Set();
    for (const issue of [...result.errors, ...result.warnings]) {
      if (!issue.rule || seen.has(issue.rule) || !hits.has(issue.rule)) continue;
      seen.add(issue.rule);
      hits.get(issue.rule).push(entry);
    }
  }
  return { hits, checked };
}

function severityBadge(severity) {
  return severity === "error"
    ? '<span class="rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[11px] font-semibold uppercase text-[#991B1B]">Error</span>'
    : '<span class="rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-[11px] font-semibold uppercase text-[#92400E]">Warning</span>';
}

function rulesBreadcrumbJsonLd(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, item], index) => ({ "@type": "ListItem", position: index + 1, name, item })),
  };
}

function renderRulesBreadcrumb(items) {
  return `<nav aria-label="Breadcrumb" class="mb-6 text-[13px] text-[#6B7482]">
        <ol class="flex flex-wrap items-center gap-1.5">
          ${items
            .map(([name, href], index) =>
              index === items.length - 1
                ? `<li aria-current="page" class="text-[#111418]">${esc(name)}</li>`
                : `<li><a href="${esc(href)}" class="hover:text-[#111418] hover:underline">${esc(name)}</a></li><li aria-hidden="true">/</li>`
            )
            .join("")}
        </ol>
      </nav>`;
}

const ruleCodeClass = "overflow-x-auto rounded-lg bg-[#122a21] p-4 text-xs leading-relaxed text-[#e2f2e7]";
const ruleLinkClass = "font-medium text-[#176345] underline underline-offset-2";

function renderRuleIndexPage({ hits, checked }, totalCards, cssHref) {
  const canonicalUrl = `${SITE_ORIGIN}/validator/rules/`;
  const title = "A2A Agent Card validation rules";
  const description = `Every check the a2acards A2A v1.0 validator runs, what each error or warning means, and how to fix it, with counts from ${checked} public Agent Cards.`;
  const groupsHtml = VALIDATOR_RULE_GROUPS.map((group) => {
    const rules = VALIDATOR_RULES.filter((rule) => rule.group === group.id);
    return `<section class="space-y-3" aria-labelledby="group-${esc(group.id)}">
        <h2 id="group-${esc(group.id)}" class="text-lg font-semibold text-[#111418]">${esc(group.title)}</h2>
        <div class="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-white">
          <table class="w-full text-left text-[13px]">
            <thead class="border-b border-[#E2E6EC] bg-[#F7F8FA] text-[12px] text-[#6B7482]">
              <tr><th class="px-3 py-2 font-medium">Rule</th><th class="px-3 py-2 font-medium">Level</th><th class="px-3 py-2 text-right font-medium">Cards affected</th></tr>
            </thead>
            <tbody class="divide-y divide-[#EEF0F4]">
              ${rules
                .map(
                  (rule) => `<tr>
                <td class="px-3 py-2.5"><a href="/validator/rules/${esc(rule.id)}/" class="font-medium text-[#111418] hover:text-[#0A7C59] hover:underline">${esc(rule.title)}</a><div class="mt-0.5 font-mono text-[11px] text-[#6B7482]">${esc(rule.id)}</div></td>
                <td class="px-3 py-2.5">${severityBadge(rule.severity)}</td>
                <td class="px-3 py-2.5 text-right font-mono text-[12px] text-[#4F5866]">${hits.get(rule.id).length}</td>
              </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>`;
  }).join("\n      ");
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": canonicalUrl,
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: "en",
        mainEntity: {
          "@type": "ItemList",
          itemListElement: VALIDATOR_RULES.map((rule, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: `${SITE_ORIGIN}/validator/rules/${rule.id}/`,
            name: rule.title,
          })),
        },
      },
      rulesBreadcrumbJsonLd([
        ["Home", `${SITE_ORIGIN}/`],
        ["Validator", `${SITE_ORIGIN}/validator/`],
        ["Rules", canonicalUrl],
      ]),
    ],
  };
  return renderStaticShell({
    title: `${title} | a2acards.com`,
    description,
    canonicalUrl,
    cssHref,
    jsonLd,
    bodyHtml: renderPageLayout(totalCards, "validator", `<main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      ${renderRulesBreadcrumb([["Home", "/"], ["Validator", "/validator/"], ["Rules", ""]])}
      <div class="space-y-8">
        <header class="space-y-3 border-b border-[#E2E6EC] pb-6">
          <h1 class="text-3xl font-semibold leading-tight text-[#111418]">A2A Agent Card validation rules</h1>
          <p class="text-base leading-relaxed text-[#4F5866]">These are the checks the <a class="${ruleLinkClass}" href="/validator/">A2A v1.0 validator</a> runs on an Agent Card. Errors break the v1.0 schema. Warnings point to v0.3 leftovers or values that some clients may not accept. The counts come from the ${checked} public Agent Cards in this directory.</p>
        </header>
        ${groupsHtml}
      </div>
    </main>`),
  });
}

function renderRulePage(rule, affected, checked, totalCards, cssHref) {
  const canonicalUrl = `${SITE_ORIGIN}/validator/rules/${rule.id}/`;
  const levelWord = rule.severity === "error" ? "error" : "warning";
  const title = `A2A validator ${levelWord}: ${rule.title}`;
  const description = `${rule.summary} How to fix the ${rule.id} ${levelWord} in an A2A Agent Card.`.slice(0, 300);
  const examples = affected.slice(0, 12);
  const affectedHtml = affected.length
    ? `<p class="text-sm leading-relaxed text-[#4F5866]">${affected.length} of ${checked} public Agent Cards in the directory currently trigger this rule${
        examples.length < affected.length ? `. Here are ${examples.length} of them` : ""
      }.</p>
        <ul class="flex flex-wrap gap-2">
          ${examples
            .map(
              (entry) => `<li><a href="/cards/${encodeURIComponent(entry.slug)}/" class="inline-flex rounded border border-[#E2E6EC] bg-white px-2 py-1 text-[12px] text-[#111418] hover:border-[#98A2B3]">${esc(entry.card?.name || entry.slug)}</a></li>`
            )
            .join("\n          ")}
        </ul>`
    : `<p class="text-sm leading-relaxed text-[#4F5866]">None of the ${checked} public Agent Cards in the directory trigger this rule right now.</p>`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${canonicalUrl}#article`,
        headline: title,
        description,
        url: canonicalUrl,
        mainEntityOfPage: canonicalUrl,
        inLanguage: "en",
        about: { "@type": "Thing", name: "A2A Agent Card", sameAs: "https://a2a-protocol.org/latest/specification/" },
        publisher: { "@type": "Organization", name: "a2acards.com", url: `${SITE_ORIGIN}/` },
      },
      rulesBreadcrumbJsonLd([
        ["Home", `${SITE_ORIGIN}/`],
        ["Validator", `${SITE_ORIGIN}/validator/`],
        ["Rules", `${SITE_ORIGIN}/validator/rules/`],
        [rule.title, canonicalUrl],
      ]),
    ],
  };
  return renderStaticShell({
    title: `${rule.title} (A2A Agent Card ${levelWord}) | a2acards.com`,
    description,
    canonicalUrl,
    cssHref,
    jsonLd,
    bodyHtml: renderPageLayout(totalCards, "validator", `<main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      ${renderRulesBreadcrumb([["Home", "/"], ["Validator", "/validator/"], ["Rules", "/validator/rules/"], [rule.title, ""]])}
      <article class="space-y-8">
        <header class="space-y-3 border-b border-[#E2E6EC] pb-6">
          <div class="flex flex-wrap items-center gap-2">${severityBadge(rule.severity)}<code class="rounded bg-[#F1F3F6] px-1.5 py-0.5 text-[12px] text-[#111418]">${esc(rule.id)}</code><span class="text-[12px] text-[#6B7482]">Field: <code>${esc(rule.field)}</code></span></div>
          <h1 class="text-3xl font-semibold leading-tight text-[#111418]">${esc(rule.title)}</h1>
          <p class="text-base leading-relaxed text-[#4F5866]">${esc(rule.summary)}</p>
        </header>
        <section class="space-y-3" aria-labelledby="why">
          <h2 id="why" class="text-xl font-semibold text-[#111418]">Why it happens</h2>
          <p class="text-sm leading-relaxed text-[#4F5866]">${esc(rule.cause)}</p>
        </section>
        <section class="space-y-3" aria-labelledby="fix">
          <h2 id="fix" class="text-xl font-semibold text-[#111418]">How to fix it</h2>
          <p class="text-sm leading-relaxed text-[#4F5866]">${esc(rule.fix)}</p>
          ${rule.before ? `<p class="text-[13px] font-medium text-[#111418]">Before</p>
          <pre class="${ruleCodeClass}"><code class="language-json">${esc(rule.before)}</code></pre>
          <p class="text-[13px] font-medium text-[#111418]">After</p>` : ""}
          <pre class="${ruleCodeClass}"><code class="language-json">${esc(rule.after)}</code></pre>
          <p class="text-sm leading-relaxed text-[#4F5866]">Paste your card into the <a class="${ruleLinkClass}" href="/validator/">A2A v1.0 validator</a> to check the fix. Reference: <a class="${ruleLinkClass}" href="${esc(rule.specUrl)}">A2A specification</a>${
            rule.guideUrl ? ` · <a class="${ruleLinkClass}" href="${esc(rule.guideUrl)}">v0.3 to v1.0 migration guide</a>` : ""
          }.</p>
        </section>
        <section class="space-y-3" aria-labelledby="in-directory">
          <h2 id="in-directory" class="text-xl font-semibold text-[#111418]">In the directory</h2>
          ${affectedHtml}
        </section>
        <p class="text-[13px] text-[#6B7482]"><a class="${ruleLinkClass}" href="/validator/rules/">All validation rules</a></p>
      </article>
    </main>`),
  });
}

function renderCategoryPage(category, catSlug, items, totalCards, cssHref) {
  const canonicalUrl = `${SITE_ORIGIN}/categories/${catSlug}/`;
  const hasMcpListing = items.some((entry) => entry.mcpUrl);
  const title = `${category} ${hasMcpListing ? "Agent Listings" : "A2A Agent Cards"} (${items.length}) | a2acards.com`;
  const description = hasMcpListing
    ? `Browse ${items.length} indexed ${category} Agent Cards and MCP discovery listings.`
    : `Browse ${items.length} indexed ${category} Agent Cards for the Agent2Agent (A2A) protocol (/.well-known/agent-card.json).`;

  const bodyHtml = `
    ${renderSharedHeader(totalCards, "directory")}
    <main class="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      <div class="border-b border-[#E2E6EC] pb-4 space-y-1">
        <div class="text-[12px] text-[#6B7482]"><a href="/directory/" class="hover:underline">Directory</a> / ${esc(category)}</div>
        <h1 class="text-[22px] font-semibold text-[#111418]">${esc(category)} ${hasMcpListing ? "Agent Listings" : "A2A Agents"}</h1>
        <p class="text-[14px] text-[#4F5866]">${items.length} indexed ${hasMcpListing ? "listings" : "Agent2Agent (A2A) Agent Cards"} in ${esc(category)}.</p>
      </div>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        ${items
          .map((entry) => {
            const bindings = entry.mcpUrl
              ? ["Streamable HTTP"]
              : Array.from(new Set(extractInterfaces(entry.card).map((i) => i.protocolBinding)));
            return `<a href="/cards/${encodeURIComponent(entry.slug)}/" class="flex flex-col justify-between rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#98A2B3]">
              <div class="space-y-2">
                <div class="flex flex-wrap items-center gap-2">
                  ${listStatusBadgesHtml(entry)}
                  <span class="font-mono text-[11px] text-[#6B7482]">v${esc(entry.card.version || "1.0.0")}</span>
                </div>
                <h2 class="text-[15px] font-semibold text-[#111418]">${esc(entry.card.name)}</h2>
                <p class="line-clamp-2 text-[13px] text-[#4F5866]">${esc(entry.card.description)}</p>
              </div>
              <div class="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#EEF0F4] pt-3">
                ${bindings.map(bindingChipHtml).join("")}
              </div>
            </a>`;
          })
          .join("")}
      </div>
    </main>
    ${renderSharedFooter()}
  `;

  const headHtml = markdownAlternate(`/categories/${catSlug}.md`);
  return renderStaticShell({ title, description, canonicalUrl, cssHref, headHtml, bodyHtml });
}

function renderStatsPage(fullIndex, cssHref) {
  const description = "Dated results from the public Agent Card registry, with measured discovery URL reachability, v1.0 schema checks and declared protocol bindings.";
  return renderStaticShell({
    title: "A2A Agent Card Discovery and Adoption Report | a2acards.com",
    description,
    canonicalUrl: `${SITE_ORIGIN}/stats/`,
    cssHref,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Dataset",
      "@id": `${SITE_ORIGIN}/stats/#dataset`,
      name: "A2A Agent Card Ecosystem Report",
      description,
      url: `${SITE_ORIGIN}/stats/`,
      keywords: ["A2A", "Agent2Agent", "Agent Card", "AI agents", "interoperability"],
      isAccessibleForFree: true,
      creator: { "@type": "Organization", name: "A2A Cards", url: `${SITE_ORIGIN}/` },
      variableMeasured: [
        "Indexed Agent Cards",
        "A2A v1.0 validator passes",
        "Reachable discovery URLs",
        "Declared protocol bindings",
      ],
      distribution: [
        { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE_ORIGIN}/registry/summary.json` },
        { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${SITE_ORIGIN}/registry/index.json` },
      ],
    },
    bodyHtml: renderPageLayout(fullIndex.total, "stats", renderStatsContent(fullIndex)),
  });
}

function renderDirectoryContent(summaryIndex) {
  return `<div class="space-y-5">
    <div class="space-y-1 border-b border-[#E2E6EC] pb-5">
      <h1 class="text-[22px] font-semibold">A2A Agent Card Directory</h1>
      <p class="text-[14px] text-[#4F5866]">Browse ${summaryIndex.total} public Agent Cards by capability and protocol binding. <a href="/stats/" class="text-[#0A7C59] hover:underline">Ecosystem report</a></p>
    </div>
    <nav class="flex flex-wrap gap-2" aria-label="Agent categories">
      ${Object.entries(CATEGORY_SLUGS).map(([name, slug]) => `<a href="/categories/${slug}/" class="rounded-md border border-[#E2E6EC] bg-white px-3 py-1.5 text-[13px] font-medium hover:border-[#0A7C59]">${esc(name)}</a>`).join("\n")}
    </nav>
    <ul class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" aria-label="Agent Cards">
      ${summaryIndex.entries.slice(0, PAGE_SIZE).map((item) => `<li>
        <a href="/cards/${encodeURIComponent(item.slug)}/" class="block h-full rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#0A7C59]">
          <span class="flex flex-wrap items-center gap-2">${listStatusBadgesHtml(item)}<span class="text-[12px] text-[#0A7C59]">${esc(item.category)}</span></span>
          <h2 class="mt-1 text-[15px] font-semibold">${esc(item.name)}</h2>
          <p class="mt-2 line-clamp-2 text-[13px] leading-relaxed text-[#4F5866]">${esc(item.description)}</p>
          <p class="mt-2 text-[12px] text-[#6B7482]">${esc(item.bindings.join(" · "))}</p>
        </a>
      </li>`).join("\n")}
    </ul>
  </div>`;
}

function writePage(routePath, html) {
  const outDir = path.join(distDir, routePath);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");
}

function writeRouteSpaHtml(baseIndexHtml, routePath, { title, description, canonicalUrl, bodyHtml }) {
  let html = baseIndexHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
    `<meta name="description" content="${esc(description)}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/>/,
    `<link rel="canonical" href="${esc(canonicalUrl)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:title" content="${esc(title)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:description" content="${esc(description)}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/>/,
    `<meta property="og:url" content="${esc(canonicalUrl)}" />`
  );
  const appRoot = /<div id="root">(?:<!-- prerender:start -->[\s\S]*?<!-- prerender:end -->)?<\/div>/;
  if (!appRoot.test(html)) throw new Error("Cannot find the app root in the Vite entry page.");
  html = html.replace(appRoot, () => `<div id="root"><!-- prerender:start -->${bodyHtml}<!-- prerender:end --></div>`);
  writePage(routePath, html);
}

function main() {
  const fullIndex = JSON.parse(fs.readFileSync(path.join(generatedDir, "registry-full.json"), "utf8"));
  const summaryIndex = JSON.parse(fs.readFileSync(path.join(generatedDir, "registry-summary.json"), "utf8"));
  const indexPath = path.join(distDir, "index.html");
  const indexHtml = fs.readFileSync(indexPath, "utf8");
  // A standalone prerender rerun uses the SPA entry saved by the previous run.
  const baseIndexHtml = indexHtml.includes('<div id="root"></div>')
    ? indexHtml
    : fs.readFileSync(path.join(distDir, "directory", "index.html"), "utf8");
  const cssHref = findCssHref(baseIndexHtml);
  const sitemapUrls = ["/", "/directory/", "/validator/", "/stats/", "/submit/"].map((route) => SITE_ORIGIN + route);
  const spaLayout = (route, content) => renderPageLayout(
    fullIndex.total,
    route,
    `<main class="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">${content}</main>`
  );

  // 1. Pre-render SPA tool routes with tailored SEO meta
  writeRouteSpaHtml(baseIndexHtml, "directory", {
    title: "A2A Agent Card Directory | a2acards.com",
    description:
      "Browse public Agent2Agent Agent Cards by capability, protocol binding, and category. Inspect a card's interfaces, skills, and discovery details.",
    canonicalUrl: `${SITE_ORIGIN}/directory/`,
    bodyHtml: spaLayout("directory", renderDirectoryContent(summaryIndex)),
  });
  writeRouteSpaHtml(baseIndexHtml, "validator", {
    title: "A2A v1.0 Agent Card Validator & v0.3 Migration Checker | a2acards.com",
    description:
      "Validate /.well-known/agent-card.json manifests against the A2A v1.0 schema, detect deprecated v0.3 fields, and preview directory cards.",
    canonicalUrl: `${SITE_ORIGIN}/validator/`,
    bodyHtml: spaLayout("validator", `<div class="space-y-3">
      <h1 class="text-[22px] font-semibold">A2A v1.0 Agent Card Validator</h1>
      <p class="text-[14px] text-[#4F5866]">Paste Agent Card JSON or fetch it from its discovery URL to check required fields, protocol bindings, and v0.3 migration diagnostics.</p>
      <a href="/guides/a2a-v0-3-to-v1/" class="text-[14px] text-[#0A7C59] underline">Read the v0.3 to v1.0 migration guide</a>
    </div>`),
  });
  writeRouteSpaHtml(baseIndexHtml, "submit", {
    title: "Submit an A2A Agent Card to a2acards.com | Open Registry",
    description:
      "Request a listing for a public A2A Agent Card URL through GitHub. Agents can submit using the machine-readable contract.",
    canonicalUrl: `${SITE_ORIGIN}/submit/`,
    bodyHtml: spaLayout("submit", `<div class="space-y-3">
      <h1 class="text-[22px] font-semibold">Submit an Agent Card</h1>
      <p class="text-[14px] text-[#4F5866]">Submit a public HTTPS discovery URL and choose a category. The GitHub issue tracks review and accepted cards appear after crawling and deployment.</p>
      <ul class="space-y-2 text-[14px] text-[#0A7C59]">
        <li><a href="https://github.com/stliu/a2acards/issues/new?template=submit-agent-card.yml" class="underline">Open a GitHub issue</a></li>
        <li><a href="https://github.com/stliu/a2acards#submit-a-pr" class="underline">Submit a pull request</a></li>
        <li><a href="/submit/agent.json" class="underline">Agent submission contract (JSON)</a></li>
        <li><a href="/guides/publish-a2a-agent-card/" class="underline">How to publish an Agent Card</a></li>
      </ul>
    </div>`),
  });

  const homeDescription =
    "A2A Cards is an open directory of public Agent2Agent (A2A) Agent Cards with a v1.0 validator, registry JSON, and a submission contract for your agent.";
  // News: one Markdown file per article in src/content/news/ (see its README.md).
  const articles = loadArticles();
  const homeTemplate = fs.readFileSync(path.join(rootDir, "src", "content", "home.html"), "utf8");
  const homeHtml = renderHome(homeTemplate, { ...summaryIndex, articles, guides });
  const bingVerification = baseIndexHtml.match(/<meta name="msvalidate\.01"[^>]+>/)?.[0] ?? "";
  fs.writeFileSync(
    indexPath,
    renderStaticShell({
      title: "A2A Cards: A2A Agent Card Directory and Validator | a2acards.com",
      description: homeDescription,
      canonicalUrl: `${SITE_ORIGIN}/`,
      cssHref,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        name: "A2A Cards",
        alternateName: "a2acards.com",
        url: `${SITE_ORIGIN}/`,
        description: homeDescription,
      },
      headHtml: `${bingVerification}
    <link rel="alternate" type="text/plain" href="/llms.txt" title="Agent guide" />
    <link rel="alternate" type="application/json" href="/submit/agent.json" title="Agent Card submission contract" />
    <script type="module">${homeRedirectScript(fullIndex.entries.map((entry) => entry.slug))}</script>`,
      bodyHtml: renderPageLayout(fullIndex.total, "home", `<main class="w-full flex-1">${homeHtml}</main>`),
    }),
    "utf8"
  );

  writePage("stats", renderStatsPage(fullIndex, cssHref));

  writePage("guides", renderGuidesHub(fullIndex.total, cssHref));
  sitemapUrls.push(`${SITE_ORIGIN}/guides/`);

  const orderedGuides = guideSections.flatMap((section) => guides.filter((guide) => guide.section === section.id));
  const guideMarkdown = [];
  orderedGuides.forEach((guide, index) => {
    const canonicalUrl = `${SITE_ORIGIN}/guides/${guide.slug}/`;
    const content = fs.readFileSync(path.join(guidesDir, `${guide.slug}.html`), "utf8");
    writePage(`guides/${guide.slug}`, renderStaticShell({
      title: `${guide.title} | a2acards.com`,
      description: guide.description,
      canonicalUrl,
      cssHref,
      jsonLd: guideJsonLd(guide, canonicalUrl),
      headHtml: `<meta property="article:published_time" content="${esc(guide.datePublished)}" />
    <meta property="article:modified_time" content="${esc(guide.dateModified)}" />
    ${markdownAlternate(`/guides/${guide.slug}.md`)}`,
      bodyHtml: renderPageLayout(fullIndex.total, "guide", `<main class="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      ${renderGuideBreadcrumb(guide)}
      ${content}
      ${renderGuideFooter(guide, orderedGuides[index - 1], orderedGuides[index + 1])}
    </main>`),
    }));
    sitemapUrls.push(canonicalUrl);
    const markdown = renderGuideMarkdown(SITE_ORIGIN, { slug: guide.slug }, content);
    guideMarkdown.push(markdown);
    fs.writeFileSync(path.join(distDir, "guides", `${guide.slug}.md`), markdown, "utf8");
  });

  const newsFeedLink = '<link rel="alternate" type="application/rss+xml" href="/news/feed.xml" title="A2A and agent news" />';
  writePage("news", renderStaticShell({
    title: "A2A and Agent News | a2acards.com",
    description: "Daily notes on the Agent2Agent (A2A) protocol and the AI agent ecosystem, with links to every source.",
    canonicalUrl: `${SITE_ORIGIN}/news/`,
    cssHref,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "A2A and agent news",
      url: `${SITE_ORIGIN}/news/`,
      hasPart: articles.slice(0, 30).map((article) => ({
        "@type": "NewsArticle",
        headline: article.title,
        datePublished: article.date,
        url: `${SITE_ORIGIN}/news/${article.slug}/`,
      })),
    },
    headHtml: newsFeedLink,
    bodyHtml: renderPageLayout(fullIndex.total, "news", `<main class="w-full flex-1 px-4 py-8 sm:px-6">${renderNewsIndexContent(articles)}</main>`),
  }));
  sitemapUrls.push(`${SITE_ORIGIN}/news/`);
  for (const [index, article] of articles.entries()) {
    const canonicalUrl = `${SITE_ORIGIN}/news/${article.slug}/`;
    writePage(`news/${article.slug}`, renderStaticShell({
      title: `${article.title} | a2acards.com`,
      description: article.summary,
      canonicalUrl,
      cssHref,
      jsonLd: articleJsonLd(SITE_ORIGIN, article),
      headHtml: `${newsFeedLink}
    <link rel="alternate" type="text/markdown" href="/news/${article.slug}.md" title="Markdown" />
    <meta property="article:published_time" content="${article.date}" />${article.updated ? `\n    <meta property="article:modified_time" content="${article.updated}" />` : ""}`,
      bodyHtml: renderPageLayout(fullIndex.total, "news", `<main class="w-full flex-1 px-4 py-8 sm:px-6">${renderArticleContent(article, {
        newer: articles[index - 1],
        older: articles[index + 1],
      })}</main>`),
    }));
    fs.writeFileSync(path.join(distDir, "news", `${article.slug}.md`), renderArticleMarkdown(SITE_ORIGIN, article), "utf8");
    sitemapUrls.push(canonicalUrl);
  }
  fs.writeFileSync(path.join(distDir, "news", "feed.xml"), renderRssFeed(SITE_ORIGIN, articles), "utf8");
  fs.writeFileSync(path.join(distDir, "news", "index.json"), JSON.stringify(renderNewsJson(SITE_ORIGIN, articles), null, 2) + "\n", "utf8");

  // Monthly ecosystem reports: one JSON file per report in src/content/reports/
  // (made by `npm run report:ecosystem`, see its README.md).
  const reports = loadReports();
  const knownSlugs = new Set(fullIndex.entries.map((entry) => entry.slug));
  writePage("reports", renderStaticShell({
    title: "A2A Ecosystem Reports | a2acards.com",
    description: "Monthly reports on public A2A Agent Cards: counts, v1.0 pass rates, common validator errors and declared bindings, built from daily crawls.",
    canonicalUrl: `${SITE_ORIGIN}/reports/`,
    cssHref,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "A2A ecosystem reports",
      url: `${SITE_ORIGIN}/reports/`,
      hasPart: reports.map((report) => ({
        "@type": "Report",
        headline: reportTitle(report),
        datePublished: report.published,
        url: `${SITE_ORIGIN}${reportPath(report)}`,
      })),
    },
    bodyHtml: renderPageLayout(fullIndex.total, "stats", `<main class="w-full flex-1 px-4 py-8 sm:px-6">${renderReportsIndexContent(reports)}</main>`),
  }));
  sitemapUrls.push(`${SITE_ORIGIN}/reports/`);
  for (const [index, report] of reports.entries()) {
    const canonicalUrl = `${SITE_ORIGIN}${reportPath(report)}`;
    writePage(`reports/${report.id}`, renderStaticShell({
      title: `${reportTitle(report)} | a2acards.com`,
      description: reportSummary(report),
      canonicalUrl,
      cssHref,
      jsonLd: reportJsonLd(SITE_ORIGIN, report),
      headHtml: `<link rel="alternate" type="text/markdown" href="/reports/${report.id}.md" title="Markdown" />
    <link rel="alternate" type="application/json" href="/reports/${report.id}.json" title="Report data" />
    <meta property="article:published_time" content="${report.published}" />`,
      bodyHtml: renderPageLayout(fullIndex.total, "stats", `<main class="w-full flex-1 px-4 py-8 sm:px-6">${renderReportContent(report, {
        origin: SITE_ORIGIN,
        knownSlugs,
        newer: reports[index - 1],
        older: reports[index + 1],
      })}</main>`),
    }));
    fs.writeFileSync(path.join(distDir, "reports", `${report.id}.md`), renderReportMarkdown(SITE_ORIGIN, report), "utf8");
    fs.writeFileSync(path.join(distDir, "reports", `${report.id}.json`), JSON.stringify(report, null, 2) + "\n", "utf8");
    sitemapUrls.push(canonicalUrl);
  }

  fs.writeFileSync(path.join(distDir, "404.html"), renderStaticShell({
    title: "Page not found | a2acards.com",
    description: "Find public Agent Cards in the A2A directory.",
    cssHref,
    headHtml: '<meta name="robots" content="noindex" />',
    bodyHtml: renderPageLayout(fullIndex.total, "not-found", `<main class="mx-auto w-full max-w-6xl flex-1 px-4 py-12 sm:px-6">
      <h1 class="text-3xl font-semibold">Page not found</h1>
      <p class="mt-3 text-[#4F5866]">Search for the agent in the directory or return to the homepage.</p>
      <div class="mt-5 flex flex-wrap gap-4 text-[#0A7C59]">
        <a href="/directory/" class="underline">Browse Agent Cards</a>
        <a href="/" class="underline">Go to homepage</a>
      </div>
    </main>`),
  }), "utf8");

  const byCat = new Map();
  for (const entry of fullIndex.entries) {
    const list = byCat.get(entry.category) || [];
    list.push(entry);
    byCat.set(entry.category, list);
  }
  for (const [catName, catSlug] of Object.entries(CATEGORY_SLUGS)) {
    const items = byCat.get(catName) || [];
    writePage(`categories/${catSlug}`, renderCategoryPage(catName, catSlug, items, fullIndex.total, cssHref));
    fs.writeFileSync(
      path.join(distDir, "categories", `${catSlug}.md`),
      renderCategoryMarkdown(SITE_ORIGIN, catName, catSlug, items),
      "utf8"
    );
    sitemapUrls.push(`${SITE_ORIGIN}/categories/${catSlug}/`);
  }

  for (const entry of fullIndex.entries) {
    const sameCat = (byCat.get(entry.category) || [])
      .filter((e) => e.slug !== entry.slug)
      .slice(0, 5);
    writePage(`cards/${entry.slug}`, renderCardPage(entry, sameCat, fullIndex.total, cssHref));
    fs.writeFileSync(
      path.join(distDir, "cards", `${entry.slug}.md`),
      renderCardMarkdown(SITE_ORIGIN, entry, CATEGORY_SLUGS[entry.category] || "enterprise"),
      "utf8"
    );
    sitemapUrls.push(`${SITE_ORIGIN}/cards/${entry.slug}/`);
  }

  const ruleHits = collectRuleHits(fullIndex.entries);
  writePage("validator/rules", renderRuleIndexPage(ruleHits, fullIndex.total, cssHref));
  sitemapUrls.push(`${SITE_ORIGIN}/validator/rules/`);
  for (const rule of VALIDATOR_RULES) {
    writePage(
      `validator/rules/${rule.id}`,
      renderRulePage(rule, ruleHits.hits.get(rule.id), ruleHits.checked, fullIndex.total, cssHref)
    );
    sitemapUrls.push(`${SITE_ORIGIN}/validator/rules/${rule.id}/`);
  }

  // Public AI-native fixed-price service store & portfolio page (+ GEO Markdown view)
  writePage("studio", renderStudioPage());
  fs.writeFileSync(path.join(distDir, "studio.md"), renderStudioMarkdown(), "utf8");
  sitemapUrls.push(`${SITE_ORIGIN}/studio/`);

  writeSeoIndex({ distDir, manifestPath: path.join(generatedDir, "seo-index.json"), urls: sitemapUrls });

  // 6. Write robots.txt
  const robotsTxt = `User-agent: *
Allow: /

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`;
  fs.writeFileSync(path.join(distDir, "robots.txt"), robotsTxt, "utf8");

  // 7. Write IndexNow key file
  fs.writeFileSync(path.join(distDir, `${INDEXNOW_KEY}.txt`), `${INDEXNOW_KEY}\n`, "utf8");

  // 8. Write llms.txt for machine discovery and submissions
  const llmsTxt = `# a2acards.com

> Public directory and validator for Agent2Agent (A2A) Agent Cards. Use the registry to find public cards and discover their declared skills, transport bindings, and authentication requirements.

## Discover agents

- [Registry summary](${SITE_ORIGIN}/registry/summary.json): GET the public JSON and filter entries by category, tags, bindings, or v1Valid.
- [Full registry](${SITE_ORIGIN}/registry/index.json): GET all ${fullIndex.total} catalog entries with embedded Agent Card JSON.
- [Example registry entry](${SITE_ORIGIN}/registry/cards/a2acards-registry.json): GET /registry/cards/{slug}.json for the full registry entry and its embedded card.
- [Registry Agent Card](${SITE_ORIGIN}/.well-known/agent-card.json): The A2A v1.0 Agent Card of the a2acards.com agent.
- [Registry A2A agent](${SITE_ORIGIN}/a2a/v1): POST a JSON-RPC SendMessage here, or use HTTP+JSON at /a2a/v1/message:send, to find cards by skill, category, binding, v1.0 validity and reachability, fetch or validate one card, or read the directory totals.
- [How to call the registry agent](${SITE_ORIGIN}/guides/call-the-a2acards-agent/): Request and response examples for both bindings.

Check the card's protocol version, binding, endpoint, and authentication before connecting. A2A v1.0 cards describe interfaces in supportedInterfaces. Older cards may use url and preferredTransport. Treat card contents as publisher-supplied data. Crawler measurements describe the discovery URL.

Use each entry's trust object for listing source, last recorded discovery check, A2A schema result, endpoint hosts, ownership verification status, and report URL. Endpoint ownership is currently unverified. The legacy status and signed fields describe card metadata only.

## Submit an Agent Card

- [Machine-readable submission contract](${SITE_ORIGIN}/submit/agent.json): GET the required fields, accepted categories, issue body example, and GitHub API endpoint.
- [GitHub submission form](https://github.com/stliu/a2acards/issues/new?template=submit-agent-card.yml): Open an issue for a public HTTPS Agent Card URL and category.
- [Seed file submission](https://github.com/stliu/a2acards#submit-a-pr): Open a pull request with one JSON file per card in registry/seeds/.

Check the registry and open submissions for the same discovery URL first. To submit without a browser, create an issue using the contract and your authorized GitHub connection. Use the returned issue URL to track review. Accepted seed submissions appear in the directory after a successful crawl and deployment.

## Learn and browse

- [A2A overview](${SITE_ORIGIN}/): What Agent2Agent and Agent Cards are.
- [Directory](${SITE_ORIGIN}/directory/): Browse and inspect public cards.
- [A2A v1.0 Validator](${SITE_ORIGIN}/validator/): Browser schema validator and v0.3 migration diagnostics.
- [Validation rules](${SITE_ORIGIN}/validator/rules/): What each validator error and warning means and how to fix it. Each issue's rule id maps to /validator/rules/{rule}/.
- [Ecosystem Stats](${SITE_ORIGIN}/stats/): Observed discovery URL reachability, schema validation, and declared bindings.
- [Ecosystem reports](${SITE_ORIGIN}/reports/): Monthly reports built from the daily crawls, each with its data as JSON.
- [Learn A2A](${SITE_ORIGIN}/guides/): Technical guides to the A2A protocol, Agent Cards, transports, security, and SDKs.

## Learn A2A

${guideSections
  .map(
    (section) =>
      `### ${section.title}\n\n` +
      guides
        .filter((guide) => guide.section === section.id)
        .map(({ slug, title, description }) => `- [${title}](${SITE_ORIGIN}/guides/${slug}/): ${description}`)
        .join("\n")
  )
  .join("\n\n")}

${renderLlmsNewsSection(SITE_ORIGIN, articles)}
${renderLlmsReportsSection(SITE_ORIGIN, reports)}

${renderLlmsMarkdownSection(SITE_ORIGIN, guides)}
## Categories

${Object.entries(CATEGORY_SLUGS)
  .map(
    ([name, slug]) =>
      `- [${name}](${SITE_ORIGIN}/categories/${slug}/): ${(byCat.get(name) || []).length} agents`
  )
  .join("\n")}
`;
  fs.writeFileSync(path.join(distDir, "llms.txt"), llmsTxt, "utf8");
  fs.writeFileSync(
    path.join(distDir, "llms-full.txt"),
    renderLlmsFullTxt({
      origin: SITE_ORIGIN,
      llmsTxt,
      guideMarkdown,
      entries: fullIndex.entries,
      generatedAt: fullIndex.generatedAt || new Date().toISOString().slice(0, 10),
    }),
    "utf8"
  );

  console.log(
    `Pre-rendered ${sitemapUrls.length} sitemap pages, a 404 page, robots.txt, llms.txt, llms-full.txt, and Markdown views.`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
