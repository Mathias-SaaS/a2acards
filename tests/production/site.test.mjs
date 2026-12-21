import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import test from "node:test";
import { unstable_startWorker } from "wrangler";

const localStylesheet = /<link rel="stylesheet" href="\/assets\/[^"]+\.css"/;

test("production assets migrate the app studio and keep the registry discoverable", { timeout: 120_000 }, async (t) => {
  // The build already ran the prerender once. A second run against the same
  // dist must give the same pages, so run it again before serving.
  execFileSync(process.execPath, ["scripts/prerender-seo.mjs"], { stdio: "ignore" });

  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    dev: { server: { port: 0 }, persist: false },
  });
  t.after(() => worker.dispose());
  const origin = await worker.url;
  const request = (route, options) => fetch(new URL(route, origin), { redirect: "manual", ...options });

  const studioUrl = "https://apps.a2acards.com/";
  const queries = ["", "?utm_source=test", "?utm_source=test&ref=a%2Fb&ref=second"];
  for (const method of ["HEAD", "GET"]) {
    for (const route of ["/apps", "/apps/"]) {
      for (const search of queries) {
        const response = await request(`${route}${search}`, { method });
        assert.equal(response.status, 301, `${method} ${route}${search}`);
        assert.equal(response.headers.get("location"), studioUrl + search);
      }
    }
  }

  for (const method of ["HEAD", "GET"]) {
    const alias = await request("/llm.txt", { method });
    assert.equal(alias.status, 301, `${method} /llm.txt`);
    const location = alias.headers.get("location");
    assert.ok(location);
    assert.equal(new URL(location, origin).href, new URL("/llms.txt", origin).href);
  }

  const agentGuide = await request("/llms.txt");
  assert.equal(agentGuide.status, 200);
  assert.match(agentGuide.headers.get("content-type") ?? "", /^text\/plain\b/);
  assert.match(await agentGuide.text(), /https:\/\/a2acards\.com\/submit\/agent\.json/);

  const home = await request("/");
  assert.equal(home.status, 200);
  const html = await home.text();
  const studioLink = /<a\b[^>]*\bhref="https:\/\/apps\.a2acards\.com\/"/;
  assert.match(html.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? "", studioLink);
  assert.match(html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0] ?? "", studioLink);
  assert.doesNotMatch(html, /href="\/apps\/?"/);
  assert.match(html, localStylesheet, "home page loads the site stylesheet");

  const cardSlug = fs.readdirSync("dist/cards", { withFileTypes: true }).find((entry) => entry.isDirectory())?.name;
  assert.ok(cardSlug, "at least one card page was pre-rendered");
  const card = await request(`/cards/${cardSlug}/`);
  assert.equal(card.status, 200);
  assert.match(await card.text(), localStylesheet, "card page loads the site stylesheet");

  // Crawled listings show their 30-day uptime; the curated first-party card is not crawled.
  const summary = JSON.parse(fs.readFileSync("dist/registry/summary.json", "utf8"));
  const crawled = summary.entries.find((entry) => entry.source === "crawled");
  assert.ok(crawled, "at least one crawled listing");
  assert.match(await (await request(`/cards/${crawled.slug}/`)).text(), /<section id="uptime"/);
  assert.doesNotMatch(await (await request("/cards/a2acards-registry/")).text(), /id="uptime"/);

  for (const route of ["/validator/rules/", "/validator/rules/interfaces-required/"]) {
    assert.equal((await request(route)).status, 200, route);
  }

  const sitemap = await request("/sitemap.xml");
  assert.equal(sitemap.status, 200);
  const xml = await sitemap.text();
  assert.match(xml, /<loc>https:\/\/a2acards\.com\/directory\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/a2acards\.com\/guides\/<\/loc>/);
  assert.doesNotMatch(xml, /<loc>https:\/\/a2acards\.com\/apps\/?<\/loc>/);

  const news = await request("/news/");
  assert.equal(news.status, 200);
  assert.match(await news.text(), /<link rel="alternate" type="application\/rss\+xml" href="\/news\/feed\.xml"/);
  const feed = await request("/news/feed.xml");
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type") ?? "", /^application\/rss\+xml\b/);
  assert.match(await feed.text(), /<atom:link href="https:\/\/a2acards\.com\/news\/feed\.xml"/);
  const newsIndex = await request("/news/index.json");
  assert.match(newsIndex.headers.get("content-type") ?? "", /^application\/json\b/);
  assert.equal((await newsIndex.json()).schemaVersion, 1);
  assert.match(xml, /<loc>https:\/\/a2acards\.com\/news\/<\/loc>/);

  const reportsIndex = await request("/reports/");
  assert.equal(reportsIndex.status, 200);
  assert.match(await reportsIndex.text(), /href="\/reports\/\d{4}-\d{2}\/"/, "reports index links a report");
  assert.match(xml, /<loc>https:\/\/a2acards\.com\/reports\/<\/loc>/);
  const reportFile = fs.readdirSync("src/content/reports").filter((name) => name.endsWith(".json")).sort().at(-1);
  if (reportFile) {
    const id = reportFile.replace(/\.json$/, "");
    const reportPage = await request(`/reports/${id}/`);
    assert.equal(reportPage.status, 200);
    assert.match(await reportPage.text(), localStylesheet, "report page loads the site stylesheet");
    const reportData = await request(`/reports/${id}.json`);
    assert.match(reportData.headers.get("content-type") ?? "", /^application\/json\b/);
    assert.equal((await reportData.json()).id, id);
    const reportMarkdown = await request(`/reports/${id}.md`);
    assert.match(reportMarkdown.headers.get("content-type") ?? "", /^text\/markdown\b/);
    assert.match(xml, new RegExp(`<loc>https://a2acards\\.com/reports/${id}/</loc>`));
  }

  const fullGuide = await request("/llms-full.txt");
  assert.equal(fullGuide.status, 200);
  assert.match(fullGuide.headers.get("content-type") ?? "", /^text\/plain\b/);
  assert.match(await fullGuide.text(), /# Every listed agent/);

  for (const route of [
    "/cards/a2acards-registry.md",
    "/categories/coding-dev.md",
    "/guides/publish-a2a-agent-card.md",
  ]) {
    const markdown = await request(route);
    assert.equal(markdown.status, 200, route);
    assert.match(markdown.headers.get("content-type") ?? "", /^text\/markdown\b/, route);
    assert.match(await markdown.text(), /^# /, route);
  }
  const cardPage = await (await request("/cards/a2acards-registry/")).text();
  assert.match(cardPage, /<link rel="alternate" type="text\/markdown" href="\/cards\/a2acards-registry\.md"/);

  for (const route of ["/directory/", "/guides/", "/guides/what-is-a2a/", "/registry/index.json", "/.well-known/agent-card.json"]) {
    assert.equal((await request(route)).status, 200, route);
  }

  const studioPage = await request("/studio/");
  assert.equal(studioPage.status, 200, "/studio/");
  const studioHtml = await studioPage.text();
  assert.match(studioHtml, /<link rel="stylesheet" href="\/studio\/studio\.css"/);
  assert.match(studioHtml, /<script src="\/studio\/studio\.js" defer><\/script>/);
  assert.match(studioHtml, /<link rel="canonical" href="https:\/\/a2acards\.com\/studio\/"/);
  assert.doesNotMatch(studioHtml, /noindex/i);
  assert.equal((await request("/studio/studio.css")).status, 200, "/studio/studio.css");
  assert.equal((await request("/studio/studio.js")).status, 200, "/studio/studio.js");
  const studioMd = await request("/studio.md");
  assert.equal(studioMd.status, 200, "/studio.md");
  assert.match(studioMd.headers.get("content-type") ?? "", /^text\/markdown\b/);
  assert.equal((await request("/studio/images/safemethod-icon.jpg")).status, 200, "/studio/images/safemethod-icon.jpg");
  assert.equal((await request("/studio/images/safemethod-shot-1.jpg")).status, 200, "/studio/images/safemethod-shot-1.jpg");
  assert.match(xml, /<loc>https:\/\/a2acards\.com\/studio\/<\/loc>/);

  // Studio brief intake endpoint validates origin and persists to local ephemeral D1.
  const badOriginRes = await request("/api/studio-inquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
    body: JSON.stringify({ service_id: "aso-audit" }),
  });
  assert.equal(badOriginRes.status, 403);

  const localOrigin = new URL(origin).origin;
  const localOriginRes = await request("/api/studio-inquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: localOrigin },
    body: JSON.stringify({ service_id: "aso-audit" }),
  });
  assert.equal(localOriginRes.status, 403);

  const goodInquiry = await request("/api/studio-inquiry", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://a2acards.com" },
    body: JSON.stringify({
      service_id: "aso-audit",
      package_tier: "starter",
      contact_name: "Prod Test",
      reply_email: "prod-test@a2acards.invalid",
      app_or_product_url: "https://apps.apple.com/us/app/safemethod-swms-rams-pdf/id6843145696",
      target_market: "US (en-US)",
      target_deadline: "2027-01-20",
      assets_url: "",
      project_brief: "Smoke test verifying structured brief submission and D1 persistence.",
      company_website: "",
      consent_text:
        "I agree that A2A App Studio may store and use these submitted details solely to review scope and email me a fixed-price confirmation within 24 hours. No marketing list, no payment collected here.",
      source_path: "/studio/",
      details: { monetization_model: "One-time paid app or lifetime unlock" },
    }),
  });
  assert.equal(goodInquiry.status, 200);
  const inquiryJson = await goodInquiry.json();
  assert.equal(inquiryJson.ok, true);
  assert.match(inquiryJson.reference_code, /^STD-\d{8}-[A-F0-9]{6}$/);

  assert.equal((await request("/apps/missing/")).status, 404);
});
