import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { escapeHtml } from "./render-home.mjs";

export const SITE_ORIGIN = "https://a2acards.com";
export const INDEXNOW_KEY = "8f4c1d9e7b3a4026a2acards91e5c7b2";

function parsePageUrl(value) {
  const url = new URL(value);
  if (
    url.origin !== SITE_ORIGIN ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.href !== value ||
    !url.pathname.endsWith("/")
  ) {
    throw new Error(`Invalid canonical SEO URL: ${value}`);
  }
  return url;
}

export function readSeoIndex(indexPath) {
  if (!indexPath || !fs.existsSync(indexPath)) return null;

  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  if (index?.schemaVersion !== 1) {
    throw new Error(`Invalid SEO manifest at ${indexPath}`);
  }

  const pageSets = [index.pages];
  if (index.notifiedPages !== undefined) pageSets.push(index.notifiedPages);
  for (const pages of pageSets) {
    if (!pages || typeof pages !== "object" || Array.isArray(pages)) {
      throw new Error(`Invalid SEO manifest at ${indexPath}`);
    }
    for (const [url, page] of Object.entries(pages)) {
      parsePageUrl(url);
      if (!/^[a-f0-9]{64}$/.test(page?.hash ?? "") || (page.lastmod !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(page.lastmod))) {
        throw new Error(`Invalid SEO manifest entry for ${url} at ${indexPath}`);
      }
    }
  }
  return index;
}

function fingerprintPage(html, url) {
  const main = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/i)?.[0];
  if (!main) throw new Error(`Missing <main> in indexable page ${url}`);

  const metadata = [
    html.match(/<title\b[^>]*>[\s\S]*?<\/title>/i)?.[0],
    html.match(/<meta\b[^>]*\bname=["']description["'][^>]*>/i)?.[0],
    ...Array.from(html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi), (match) => match[0]),
  ];
  const content = [...metadata, main]
    .join("\n")
    .replace(/<!-- seo:volatile -->[\s\S]*?<!-- \/seo:volatile -->/g, "")
    .replace(/\sclass=(?:"[^"]*"|'[^']*')/g, "")
    .replace(/(\b(?:src|href)=["']\/assets\/[^"']+?)-[A-Za-z0-9_-]{8}(\.[^"']+["'])/g, "$1$2");
  return createHash("sha256").update(content).digest("hex");
}

export function writeSeoIndex({ distDir, manifestPath, urls }) {
  const previous = readSeoIndex(process.env.SEO_PREVIOUS_INDEX);
  const today = new Date().toISOString().slice(0, 10);
  const pages = Object.fromEntries([...new Set(urls)].sort().map((url) => {
    const { pathname } = parsePageUrl(url);
    const html = fs.readFileSync(path.join(distDir, pathname.slice(1), "index.html"), "utf8");
    const hash = fingerprintPage(html, url);
    const oldPage = previous?.pages[url];
    // On a cache miss the previous content and its dates are unknown, so a page stays undated
    // until its fingerprint changes; an unchanged page is never stamped with a deploy date.
    const lastmod = oldPage?.hash === hash ? oldPage.lastmod : previous ? today : undefined;
    return [url, { hash, ...(lastmod ? { lastmod } : {}) }];
  }));

  const xmlEntries = Object.entries(pages).map(([url, { lastmod }]) => (
    `  <url>\n    <loc>${escapeHtml(url)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n  </url>`
  ));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xmlEntries.join("\n")}\n</urlset>\n`;
  // The legacy deployment cache was only written after a successful notification.
  const notifiedPages = previous?.notifiedPages ?? previous?.pages ?? {};
  fs.writeFileSync(path.join(distDir, "sitemap.xml"), sitemap, "utf8");
  fs.writeFileSync(manifestPath, JSON.stringify({ schemaVersion: 1, pages, notifiedPages }, null, 2) + "\n", "utf8");
}

export function getChangedSeoUrls(current, previous = { pages: current.notifiedPages }) {
  const previousPages = previous?.notifiedPages ?? previous?.pages ?? {};
  const changed = Object.keys(current.pages).filter((url) => current.pages[url].hash !== previousPages[url]?.hash);
  const removed = Object.keys(previousPages).filter((url) => !Object.hasOwn(current.pages, url));
  return [...changed, ...removed].sort();
}
