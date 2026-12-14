import fs from "node:fs";
import path from "node:path";
import { escapeHtml as esc } from "./render-home.mjs";

// News articles live in src/content/news/YYYY-MM-DD-short-slug.md.
// See src/content/news/README.md for the format and the editorial rules.

export const NEWS_DIR = path.resolve(import.meta.dirname, "..", "src", "content", "news");
const FILE_PATTERN = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TOP_LEVEL_KEYS = new Set(["title", "date", "updated", "summary", "tags", "sources"]);
const SOURCE_KEYS = new Set(["title", "url", "publisher", "date"]);
const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

class NewsError extends Error {}

function fail(file, message) {
  throw new NewsError(`${file}: ${message}`);
}

function parseScalar(raw, file, lineNo) {
  const value = raw.trim();
  if (value.startsWith('"')) {
    try {
      const parsed = JSON.parse(value);
      if (typeof parsed !== "string") throw new Error();
      return parsed;
    } catch {
      fail(file, `line ${lineNo}: invalid double-quoted string`);
    }
  }
  if (value.startsWith("'")) fail(file, `line ${lineNo}: use double quotes for strings`);
  return value;
}

function parseInlineList(raw, file, lineNo) {
  const value = raw.trim();
  if (!value.startsWith("[") || !value.endsWith("]")) fail(file, `line ${lineNo}: expected a list like [a2a, release]`);
  const inner = value.slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(",").map((item) => parseScalar(item, file, lineNo));
}

/**
 * Parses the small YAML subset used by news front matter:
 * `key: value` scalars, `tags: [a, b]`, and a `sources:` list of maps.
 */
export function parseFrontMatter(text, file) {
  const lines = text.split("\n");
  const data = {};
  let i = 0;
  while (i < lines.length) {
    const lineNo = i + 1;
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i += 1;
      continue;
    }
    const match = line.match(/^([a-z]+):(?:\s+(.*))?$/);
    if (!match) fail(file, `line ${lineNo}: expected "key: value" at the start of the line`);
    const [, key, rest = ""] = match;
    if (!TOP_LEVEL_KEYS.has(key)) fail(file, `line ${lineNo}: unknown field "${key}"`);
    if (Object.hasOwn(data, key)) fail(file, `line ${lineNo}: duplicate field "${key}"`);

    if (key === "tags") {
      data.tags = parseInlineList(rest, file, lineNo);
      i += 1;
      continue;
    }

    if (key === "sources") {
      if (rest.trim()) fail(file, `line ${lineNo}: put each source on its own "  - title:" block`);
      const sources = [];
      i += 1;
      while (i < lines.length && (lines[i].startsWith("  ") || !lines[i].trim())) {
        const itemLine = lines[i];
        const itemNo = i + 1;
        if (!itemLine.trim()) {
          i += 1;
          continue;
        }
        const start = itemLine.match(/^ {2}- ([a-z]+):\s+(.*)$/);
        const cont = itemLine.match(/^ {4}([a-z]+):\s+(.*)$/);
        if (start) {
          sources.push({});
        } else if (!cont || sources.length === 0) {
          fail(file, `line ${itemNo}: sources use "  - title: ..." then "    url: ..." with two and four spaces`);
        }
        const [, sourceKey, value] = start || cont;
        const source = sources[sources.length - 1];
        if (!SOURCE_KEYS.has(sourceKey)) fail(file, `line ${itemNo}: unknown source field "${sourceKey}"`);
        if (Object.hasOwn(source, sourceKey)) fail(file, `line ${itemNo}: duplicate source field "${sourceKey}"`);
        source[sourceKey] = parseScalar(value, file, itemNo);
        i += 1;
      }
      data.sources = sources;
      continue;
    }

    if (!rest.trim()) fail(file, `line ${lineNo}: "${key}" needs a value`);
    data[key] = parseScalar(rest, file, lineNo);
    i += 1;
  }
  return data;
}

function isValidDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const SITE_BASE = "https://a2acards.com";

/** A path on this site: starts with one "/", parses to this site's origin, no backslashes or control characters. */
export function isSitePath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return false;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    const url = new URL(value, SITE_BASE);
    return url.origin === SITE_BASE && !url.username && !url.password;
  } catch {
    return false;
  }
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 2000;
  } catch {
    return false;
  }
}

/**
 * Parses and validates one article. `today` (YYYY-MM-DD, UTC) rejects future dates.
 */
export function parseArticle(fileName, text, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const fileMatch = fileName.match(FILE_PATTERN);
  if (!fileMatch) fail(fileName, "file name must look like YYYY-MM-DD-short-slug.md (lowercase letters, digits, hyphens)");
  const [, fileDate, shortSlug] = fileMatch;
  if (shortSlug.length > 80) fail(fileName, "slug after the date must be at most 80 characters");

  const normalized = text.replace(/\r\n/g, "\n");
  const fm = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!fm) fail(fileName, 'must start with front matter between "---" lines');
  const data = parseFrontMatter(fm[1], fileName);
  const body = fm[2].trim();

  for (const key of ["title", "date", "summary", "sources"]) {
    if (!Object.hasOwn(data, key)) fail(fileName, `missing required field "${key}"`);
  }
  if (data.title.length < 10 || data.title.length > 120) fail(fileName, "title must be 10 to 120 characters");
  if (data.summary.length < 40 || data.summary.length > 300) fail(fileName, "summary must be 40 to 300 characters");
  if (!isValidDate(data.date)) fail(fileName, "date must be a real YYYY-MM-DD date");
  if (data.date !== fileDate) fail(fileName, `date ${data.date} must match the file name date ${fileDate}`);
  if (data.date > today) fail(fileName, `date ${data.date} is in the future`);
  if (data.updated !== undefined) {
    if (!isValidDate(data.updated)) fail(fileName, "updated must be a real YYYY-MM-DD date");
    if (data.updated < data.date || data.updated > today) fail(fileName, "updated must be between date and today");
  }

  const tags = data.tags ?? [];
  if (tags.length > 8) fail(fileName, "use at most 8 tags");
  for (const tag of tags) {
    if (!TAG_PATTERN.test(tag)) fail(fileName, `tag "${tag}" must use lowercase letters, digits and hyphens`);
  }

  if (!Array.isArray(data.sources) || data.sources.length === 0) fail(fileName, "list at least one source");
  const seenUrls = new Set();
  for (const [index, source] of data.sources.entries()) {
    const label = `source ${index + 1}`;
    if (!source.title) fail(fileName, `${label} needs a title`);
    if (!source.url || !isHttpsUrl(source.url)) fail(fileName, `${label} needs an https url`);
    if (seenUrls.has(source.url)) fail(fileName, `${label} repeats ${source.url}`);
    seenUrls.add(source.url);
    if (source.date !== undefined && !isValidDate(source.date)) fail(fileName, `${label} date must be YYYY-MM-DD`);
  }

  if (body.length < 200) fail(fileName, "body must be at least 200 characters");
  // Rendering validates links and markup; throw early so CI reports the file.
  const html = renderMarkdown(body, fileName);

  return {
    slug: fileName.slice(0, -3),
    fileName,
    title: data.title,
    date: data.date,
    updated: data.updated,
    summary: data.summary,
    tags,
    sources: data.sources,
    body,
    html,
    wordCount: body.split(/\s+/).filter(Boolean).length,
  };
}

export function loadArticles(dir = NEWS_DIR, options) {
  if (!fs.existsSync(dir)) return [];
  const articles = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => parseArticle(name, fs.readFileSync(path.join(dir, name), "utf8"), options));
  const titles = new Map();
  for (const article of articles) {
    const key = article.title.toLowerCase();
    if (titles.has(key)) fail(article.fileName, `has the same title as ${titles.get(key)}`);
    titles.set(key, article.fileName);
  }
  return articles.sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : b.date.localeCompare(a.date)));
}

// ---------- Markdown (safe subset) ----------

const LINK_CLASS = "font-medium text-[#176345] underline underline-offset-2";

function renderInline(text, file) {
  // Split out code spans first so their contents are not formatted.
  return text
    .split(/(`[^`]+`)/)
    .map((part) => {
      if (/^`[^`]+`$/.test(part)) {
        return `<code class="rounded bg-[#F1F3F6] px-1 py-0.5 font-mono text-[0.9em] text-[#111418]">${esc(part.slice(1, -1))}</code>`;
      }
      let out = "";
      let rest = part;
      const linkPattern = /\[([^\]]+)\]\(([^)\s]+)\)/;
      let match;
      while ((match = rest.match(linkPattern))) {
        out += formatEmphasis(esc(rest.slice(0, match.index)));
        const [, label, href] = match;
        const isLocal = isSitePath(href);
        if (!isLocal && !isHttpsUrl(href)) fail(file, `link "${href}" must be https or a site path starting with /`);
        const attrs = isLocal ? "" : ' rel="noopener"';
        out += `<a class="${LINK_CLASS}" href="${esc(href)}"${attrs}>${formatEmphasis(esc(label))}</a>`;
        rest = rest.slice(match.index + match[0].length);
      }
      return out + formatEmphasis(esc(rest));
    })
    .join("");
}

function formatEmphasis(escaped) {
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-[#111418]">$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

function headingId(text) {
  return text
    .toLowerCase()
    .replace(/[`*[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

/**
 * Renders a small, safe Markdown subset: ## and ### headings, paragraphs,
 * - and 1. lists, > quotes, ``` code blocks, `code`, **bold**, *italic* and
 * [links](https://...). Raw HTML is escaped, never passed through.
 */
export function renderMarkdown(markdown, file = "article") {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const usedIds = new Set();
  let i = 0;

  const isBlockStart = (line) => /^(#{1,3} |[-*] |\d+\. |> |```)/.test(line);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const lang = line.slice(3).trim().replace(/[^a-z0-9+-]/gi, "");
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        code.push(lines[i]);
        i += 1;
      }
      if (i >= lines.length) fail(file, "code block is missing its closing ```");
      i += 1;
      out.push(`<pre class="overflow-x-auto rounded-lg bg-[#122a21] p-4 text-xs leading-relaxed text-[#e2f2e7]"><code${lang ? ` class="language-${esc(lang)}"` : ""}>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,3}) (.*)$/);
    if (heading) {
      if (!heading[2].trim()) fail(file, `line ${i + 1}: heading has no text`);
      // The article title is the page's h1, so body headings start at h2.
      const level = heading[1].length === 3 ? 3 : 2;
      let id = headingId(heading[2]) || "section";
      while (usedIds.has(id)) id += "-2";
      usedIds.add(id);
      const cls = level === 2 ? "pt-2 text-xl font-semibold text-[#111418]" : "pt-1 text-lg font-semibold text-[#111418]";
      out.push(`<h${level} id="${id}" class="${cls}">${renderInline(heading[2], file)}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^> /.test(line) || line === ">") {
      const quote = [];
      while (i < lines.length && (/^> /.test(lines[i]) || lines[i] === ">")) {
        quote.push(lines[i].replace(/^> ?/, ""));
        i += 1;
      }
      out.push(`<blockquote class="border-l-4 border-[#A7F3D0] pl-4 text-base italic leading-relaxed text-[#4F5866]">${renderInline(quote.join(" "), file)}</blockquote>`);
      continue;
    }

    const listMatch = line.match(/^([-*]|\d+\.) /);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[1]);
      const itemPattern = ordered ? /^\d+\. (.*)$/ : /^[-*] (.*)$/;
      const items = [];
      while (i < lines.length) {
        const item = lines[i].match(itemPattern);
        if (item) {
          items.push(item[1]);
        } else if (/^ {2,}\S/.test(lines[i]) && items.length) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
        } else {
          break;
        }
        i += 1;
      }
      const tag = ordered ? "ol" : "ul";
      const cls = ordered ? "list-decimal" : "list-disc";
      out.push(`<${tag} class="${cls} space-y-1.5 pl-6 text-base leading-relaxed text-[#2C333F]">${items
        .map((item) => `<li>${renderInline(item, file)}</li>`)
        .join("")}</${tag}>`);
      continue;
    }

    // The first line always belongs to the paragraph, so every pass consumes at least one line.
    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p class="text-base leading-relaxed text-[#2C333F]">${renderInline(paragraph.join(" "), file)}</p>`);
  }

  return out.join("\n");
}

// ---------- Outputs ----------

const dateFormat = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
export const formatDate = (value) => dateFormat.format(new Date(`${value}T00:00:00Z`));

export function articleUrl(origin, article) {
  return `${origin}/news/${article.slug}/`;
}

function sourceHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function renderTagChips(tags) {
  if (!tags.length) return "";
  return `<ul class="flex flex-wrap gap-1.5" aria-label="Tags">${tags
    .map((tag) => `<li class="rounded bg-[#F1F3F6] px-1.5 py-0.5 font-mono text-[11px] text-[#4F5866]">#${esc(tag)}</li>`)
    .join("")}</ul>`;
}

export function renderNewsIndexContent(articles) {
  const list = articles.length
    ? `<ol class="divide-y divide-[#EEF0F4] rounded-lg border border-[#E2E6EC] bg-white" aria-label="Articles">
      ${articles
        .map(
          (article) => `<li class="p-5">
        <article class="space-y-2">
          <time datetime="${esc(article.date)}" class="font-mono text-[12px] text-[#6B7482]">${esc(formatDate(article.date))}</time>
          <h2 class="text-[17px] font-semibold leading-snug text-[#111418]"><a href="/news/${esc(article.slug)}/" class="hover:text-[#0A7C59] hover:underline">${esc(article.title)}</a></h2>
          <p class="text-[14px] leading-relaxed text-[#4F5866]">${esc(article.summary)}</p>
          ${renderTagChips(article.tags)}
        </article>
      </li>`
        )
        .join("\n")}
    </ol>`
    : `<p class="rounded-lg border border-dashed border-[#D0D5DD] bg-white p-6 text-[14px] text-[#4F5866]">No articles yet. New A2A and agent news is added here, with links to every source.</p>`;

  return `<div class="mx-auto max-w-3xl space-y-6">
    <header class="space-y-2 border-b border-[#E2E6EC] pb-5">
      <h1 class="text-3xl font-semibold leading-tight text-[#111418]">A2A and agent news</h1>
      <p class="text-[15px] leading-relaxed text-[#4F5866]">Daily notes on the Agent2Agent (A2A) protocol and the wider AI agent ecosystem. Every article links to its sources.</p>
      <p class="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        <a href="/news/feed.xml" class="font-medium text-[#0A7C59] hover:underline">RSS feed</a>
        <a href="/news/index.json" class="font-mono text-[#0A7C59] hover:underline">/news/index.json</a>
      </p>
    </header>
    ${list}
  </div>`;
}

export function renderArticleContent(article, { newer, older } = {}) {
  const sources = `<section class="space-y-3 border-t border-[#E2E6EC] pt-6" aria-labelledby="sources">
      <h2 id="sources" class="text-lg font-semibold text-[#111418]">Sources</h2>
      <ol class="list-decimal space-y-2 pl-6 text-[14px] leading-relaxed text-[#4F5866]">
        ${article.sources
          .map(
            (source) => `<li><a class="${LINK_CLASS}" href="${esc(source.url)}" rel="noopener">${esc(source.title)}</a><span class="text-[#6B7482]"> · ${esc(source.publisher || sourceHost(source.url))}${source.date ? ` · <time datetime="${esc(source.date)}">${esc(source.date)}</time>` : ""}</span></li>`
          )
          .join("\n")}
      </ol>
    </section>`;

  const pager = newer || older
    ? `<nav class="grid gap-3 border-t border-[#E2E6EC] pt-6 sm:grid-cols-2" aria-label="More news">
      ${older ? `<a href="/news/${esc(older.slug)}/" class="rounded-lg border border-[#E2E6EC] bg-white p-4 hover:border-[#0A7C59]"><span class="text-[12px] text-[#6B7482]">Older</span><span class="mt-1 block text-[14px] font-medium text-[#111418]">${esc(older.title)}</span></a>` : "<span></span>"}
      ${newer ? `<a href="/news/${esc(newer.slug)}/" class="rounded-lg border border-[#E2E6EC] bg-white p-4 text-right hover:border-[#0A7C59]"><span class="text-[12px] text-[#6B7482]">Newer</span><span class="mt-1 block text-[14px] font-medium text-[#111418]">${esc(newer.title)}</span></a>` : ""}
    </nav>`
    : "";

  return `<article class="mx-auto max-w-3xl space-y-6">
    <nav class="flex flex-wrap items-center gap-2 text-[12px] text-[#6B7482]" aria-label="Breadcrumb">
      <a href="/news/" class="hover:text-[#111418] hover:underline">News</a>
      <span>/</span>
      <time datetime="${esc(article.date)}">${esc(formatDate(article.date))}</time>
    </nav>
    <header class="space-y-3 border-b border-[#E2E6EC] pb-6">
      <h1 class="text-3xl font-semibold leading-tight text-[#111418] sm:text-4xl">${esc(article.title)}</h1>
      <p class="text-[17px] leading-relaxed text-[#4F5866]">${esc(article.summary)}</p>
      <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6B7482]">
        <span>Published <time datetime="${esc(article.date)}">${esc(formatDate(article.date))}</time></span>
        ${article.updated ? `<span>Updated <time datetime="${esc(article.updated)}">${esc(formatDate(article.updated))}</time></span>` : ""}
        <span>${article.sources.length} ${article.sources.length === 1 ? "source" : "sources"}</span>
        <a href="/news/${esc(article.slug)}.md" class="font-mono hover:text-[#0A7C59] hover:underline">Markdown</a>
      </p>
      ${renderTagChips(article.tags)}
    </header>
    <div class="space-y-4">
      ${article.html}
    </div>
    ${sources}
    ${pager}
  </article>`;
}

export function articleJsonLd(origin, article) {
  const url = articleUrl(origin, article);
  return [
    {
      "@context": "https://schema.org",
      "@type": "NewsArticle",
      headline: article.title,
      description: article.summary,
      datePublished: article.date,
      dateModified: article.updated || article.date,
      url,
      mainEntityOfPage: url,
      inLanguage: "en",
      wordCount: article.wordCount,
      ...(article.tags.length ? { keywords: article.tags.join(", ") } : {}),
      image: `${origin}/og-card.svg`,
      author: { "@type": "Organization", name: "a2acards.com", url: `${origin}/` },
      publisher: { "@type": "Organization", name: "a2acards.com", url: `${origin}/`, logo: { "@type": "ImageObject", url: `${origin}/favicon.svg` } },
      citation: article.sources.map((source) => ({
        "@type": "CreativeWork",
        name: source.title,
        url: source.url,
        ...(source.publisher ? { publisher: { "@type": "Organization", name: source.publisher } } : {}),
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "News", item: `${origin}/news/` },
        { "@type": "ListItem", position: 2, name: article.title, item: url },
      ],
    },
  ];
}

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderRssFeed(origin, articles, limit = 30) {
  const items = articles.slice(0, limit).map((article) => {
    const url = articleUrl(origin, article);
    return `    <item>
      <title>${xmlEscape(article.title)}</title>
      <link>${xmlEscape(url)}</link>
      <guid isPermaLink="true">${xmlEscape(url)}</guid>
      <pubDate>${new Date(`${article.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${xmlEscape(article.summary)}</description>
${article.tags.map((tag) => `      <category>${xmlEscape(tag)}</category>`).join("\n")}
    </item>`.replace(/\n\n/g, "\n");
  });
  const lastBuild = articles[0] ? new Date(`${articles[0].updated || articles[0].date}T00:00:00Z`).toUTCString() : null;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>a2acards.com: A2A and agent news</title>
    <link>${origin}/news/</link>
    <atom:link href="${origin}/news/feed.xml" rel="self" type="application/rss+xml" />
    <description>Daily notes on the Agent2Agent (A2A) protocol and the AI agent ecosystem, with links to every source.</description>
    <language>en</language>
${lastBuild ? `    <lastBuildDate>${lastBuild}</lastBuildDate>\n` : ""}${items.join("\n")}
  </channel>
</rss>
`;
}

export function renderNewsJson(origin, articles) {
  return {
    schemaVersion: 1,
    feed: `${origin}/news/feed.xml`,
    total: articles.length,
    articles: articles.map((article) => ({
      slug: article.slug,
      title: article.title,
      date: article.date,
      ...(article.updated ? { updated: article.updated } : {}),
      summary: article.summary,
      tags: article.tags,
      url: articleUrl(origin, article),
      markdownUrl: `${origin}/news/${article.slug}.md`,
      sources: article.sources,
    })),
  };
}

export function renderArticleMarkdown(origin, article) {
  const sources = article.sources
    .map((source, index) => `${index + 1}. [${source.title}](${source.url})${source.publisher ? ` (${source.publisher})` : ""}`)
    .join("\n");
  return `# ${article.title}

Published ${article.date}${article.updated ? `, updated ${article.updated}` : ""} · ${articleUrl(origin, article)}

${article.summary}

${article.body}

## Sources

${sources}
`;
}

export function renderLlmsNewsSection(origin, articles, limit = 10) {
  const latest = articles
    .slice(0, limit)
    .map((article) => `- [${article.date}: ${article.title}](${origin}/news/${article.slug}.md): ${article.summary}`)
    .join("\n");
  return `## News

- [News index](${origin}/news/index.json): GET article metadata, summaries, and sources as JSON. Each article has a Markdown version at /news/{slug}.md.
- [RSS feed](${origin}/news/feed.xml): Subscribe to new A2A and agent news.
${latest}`;
}
