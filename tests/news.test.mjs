import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  articleJsonLd,
  isSitePath,
  loadArticles,
  parseArticle,
  renderMarkdown,
  renderNewsJson,
  renderRssFeed,
} from "../scripts/news.mjs";

const body = `The A2A project shipped a release today. This paragraph is long enough to pass the minimum body length check, and it links to the [spec](https://a2a-protocol.org/latest/specification/).

## What changed

- Streaming updates for **tasks**
- A new \`supportedInterfaces\` example

<script>alert(1)</script>`;

function article({ name = "2026-12-01-sample-release.md", front = {}, text = body } = {}) {
  const fields = {
    title: '"Sample A2A release: streaming"',
    date: "2026-12-01",
    summary: "A sample summary that is long enough to pass the forty character minimum.",
    tags: "[a2a, release]",
    ...front,
  };
  const lines = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`);
  return {
    name,
    text: `---\n${lines.join("\n")}\nsources:\n  - title: "Release notes"\n    url: https://github.com/a2aproject/A2A/releases\n    publisher: GitHub\n---\n${text}\n`,
  };
}

const opts = { today: "2026-12-14" };

test("parses an article and renders safe HTML", () => {
  const { name, text } = article();
  const parsed = parseArticle(name, text, opts);
  assert.equal(parsed.slug, "2026-12-01-sample-release");
  assert.equal(parsed.title, "Sample A2A release: streaming");
  assert.deepEqual(parsed.tags, ["a2a", "release"]);
  assert.deepEqual(parsed.sources, [{ title: "Release notes", url: "https://github.com/a2aproject/A2A/releases", publisher: "GitHub" }]);
  assert.match(parsed.html, /<h2 id="what-changed"/);
  assert.match(parsed.html, /<strong[^>]*>tasks<\/strong>/);
  assert.match(parsed.html, /<code[^>]*>supportedInterfaces<\/code>/);
  assert.match(parsed.html, /<a [^>]*href="https:\/\/a2a-protocol\.org\/latest\/specification\/" rel="noopener">spec<\/a>/);
  assert.doesNotMatch(parsed.html, /<script/i);
  assert.match(parsed.html, /&lt;script&gt;/);
  const mixed = article({ text: `${body}\n\n<ScRiPt>alert(2)</sCrIpT>` });
  const escaped = parseArticle(mixed.name, mixed.text, opts);
  assert.doesNotMatch(escaped.html, /<script/i);
  assert.match(escaped.html, /&lt;ScRiPt&gt;/);
});

test("rejects articles that break the format or editorial guardrails", () => {
  const cases = [
    [{ name: "2026-12-1-bad.md" }, /file name/],
    [{ front: { date: "2026-12-02" } }, /must match the file name/],
    [{ name: "2026-12-20-future.md", front: { date: "2026-12-20" } }, /in the future/],
    [{ front: { summary: "Too short" } }, /summary/],
    [{ front: { tags: "[A2A]" } }, /tag "A2A"/],
    [{ front: { author: "someone" } }, /unknown field/],
    [{ front: { title: "'single'" } }, /double quotes/],
    [{ text: "Too short." }, /at least 200/],
    [{ text: `${body}\n\n[bad](javascript:alert(1))` }, /must be https/],
    [{ text: `${body}\n\n[plain](http://example.com/)` }, /must be https/],
  ];
  for (const [input, pattern] of cases) {
    const { name, text } = article(input);
    assert.throws(() => parseArticle(name, text, opts), pattern, JSON.stringify(input));
  }

  const { text } = article();
  assert.throws(() => parseArticle("2026-12-01-x.md", text.replace(/sources:[\s\S]*?---/, "---"), opts), /missing required field "sources"/);
  assert.throws(
    () => parseArticle("2026-12-01-x.md", text.replace("    publisher: GitHub", "  - title: Dup\n    url: https://github.com/a2aproject/A2A/releases"), opts),
    /repeats/
  );
});

test("loads newest first, rejects duplicate titles, and builds feeds", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a2acards-news-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const older = article();
  const newer = article({ name: "2026-12-05-follow-up.md", front: { date: "2026-12-05", title: '"Follow-up on the A2A release"' } });
  fs.writeFileSync(path.join(dir, older.name), older.text);
  fs.writeFileSync(path.join(dir, newer.name), newer.text);
  fs.writeFileSync(path.join(dir, "README.md"), "not an article");

  const articles = loadArticles(dir, opts);
  assert.deepEqual(articles.map((a) => a.slug), ["2026-12-05-follow-up", "2026-12-01-sample-release"]);

  const origin = "https://a2acards.com";
  const rss = renderRssFeed(origin, articles);
  assert.match(rss, /<link>https:\/\/a2acards\.com\/news\/2026-12-05-follow-up\/<\/link>/);
  assert.match(rss, /<pubDate>Sat, 05 Dec 2026 00:00:00 GMT<\/pubDate>/);
  const json = renderNewsJson(origin, articles);
  assert.equal(json.total, 2);
  assert.equal(json.articles[0].markdownUrl, "https://a2acards.com/news/2026-12-05-follow-up.md");
  const [ld] = articleJsonLd(origin, articles[1]);
  assert.equal(ld["@type"], "NewsArticle");
  assert.equal(ld.datePublished, "2026-12-01");
  assert.equal(ld.citation[0].url, "https://github.com/a2aproject/A2A/releases");

  const dup = article({ name: "2026-12-06-dup.md", front: { date: "2026-12-06", title: '"Follow-up on the A2A release"' } });
  fs.writeFileSync(path.join(dir, dup.name), dup.text);
  assert.throws(() => loadArticles(dir, opts), /same title/);
});

test("markdown supports lists, quotes and code blocks", () => {
  const html = renderMarkdown("1. One\n2. Two\n\n> Quoted *text*\n\n```json\n{\"a\": \"<b>\"}\n```");
  assert.match(html, /<ol[^>]*><li>One<\/li><li>Two<\/li><\/ol>/);
  assert.match(html, /<blockquote[^>]*>Quoted <em>text<\/em><\/blockquote>/);
  assert.match(html, /<code class="language-json">\{&quot;a&quot;: &quot;&lt;b&gt;&quot;\}<\/code>/);
});

test("every checked-in news article is valid", () => {
  assert.doesNotThrow(() => loadArticles());
});

test("site links must parse to this site's origin", () => {
  assert.equal(isSitePath("/guides/what-is-a2a/"), true);
  assert.equal(isSitePath("/news/#latest"), true);
  for (const href of ["//evil.example/", "/\\evil.example/", "/\\/evil.example", "/\tevil", "https://evil.example/", "news/"]) {
    assert.equal(isSitePath(href), false, href);
  }
  assert.throws(() => renderMarkdown("See [this](/\\evil.example/x).", "a.md"), /must be https or a site path/);
  assert.match(renderMarkdown("See [stats](/stats/).", "a.md"), /href="\/stats\/"/);
});

test("an empty heading fails instead of hanging the parser", () => {
  assert.throws(() => renderMarkdown("## \nA paragraph after it.", "a.md"), /heading has no text/);
  assert.match(renderMarkdown("##\nA paragraph after it.", "a.md"), /<p[^>]*>## A paragraph after it\.<\/p>/);
});
