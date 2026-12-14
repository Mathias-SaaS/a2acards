import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const guidesDir = path.resolve(import.meta.dirname, "..", "src", "content", "guides");
const catalog = JSON.parse(fs.readFileSync(path.join(guidesDir, "guides.json"), "utf8"));
const slugs = new Set(catalog.guides.map((guide) => guide.slug));
const sectionIds = new Set(catalog.sections.map((section) => section.id));

test("guide catalog entries are complete and unique", () => {
  assert.equal(slugs.size, catalog.guides.length, "guide slugs must be unique");
  for (const guide of catalog.guides) {
    assert.match(guide.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, guide.slug);
    assert.ok(guide.title && guide.description, `${guide.slug} needs a title and description`);
    assert.ok(guide.description.length <= 170, `${guide.slug} description is too long for a meta description`);
    assert.ok(sectionIds.has(guide.section), `${guide.slug} has unknown section ${guide.section}`);
    assert.match(guide.datePublished, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(guide.dateModified, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(guide.dateModified >= guide.datePublished, `${guide.slug} was modified before it was published`);
    assert.ok(fs.existsSync(path.join(guidesDir, `${guide.slug}.html`)), `${guide.slug}.html is missing`);
  }
});

test("every guide content file is listed in the catalog", () => {
  const files = fs.readdirSync(guidesDir).filter((file) => file.endsWith(".html"));
  for (const file of files) {
    assert.ok(slugs.has(file.replace(/\.html$/, "")), `${file} is not listed in guides.json`);
  }
});

test("guide content links only to guides that exist", () => {
  for (const slug of slugs) {
    const html = fs.readFileSync(path.join(guidesDir, `${slug}.html`), "utf8");
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${slug} must have exactly one h1`);
    for (const match of html.matchAll(/href="\/guides\/([^"/#?]*)\/?[^"]*"/g)) {
      if (match[1] === "") continue;
      assert.ok(slugs.has(match[1]), `${slug} links to unknown guide ${match[1]}`);
    }
  }
});

test("JSON examples in guides parse, and full Agent Cards pass the validator", async () => {
  const { validateAgentCard } = await import("../src/lib/a2a-validator.js");
  const decode = (text) =>
    text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  let cards = 0;
  for (const slug of slugs) {
    const html = fs.readFileSync(path.join(guidesDir, `${slug}.html`), "utf8");
    for (const [index, match] of [...html.matchAll(/<code class="language-json">([\s\S]*?)<\/code>/g)].entries()) {
      const source = decode(match[1]).trim();
      const label = `${slug} JSON example ${index + 1}`;
      let value;
      try {
        value = JSON.parse(source.startsWith("{") || source.startsWith("[") ? source : `{${source}}`);
      } catch (error) {
        assert.fail(`${label} is not valid JSON: ${error.message}`);
      }
      const isFullCard = source.startsWith("{") && value && typeof value === "object" && "supportedInterfaces" in value && "name" in value;
      if (isFullCard) {
        cards += 1;
        const result = validateAgentCard(value);
        assert.deepEqual(
          result.errors.map((issue) => `${issue.path}: ${issue.message}`),
          [],
          `${label} should pass the validator`,
        );
      }
    }
  }
  assert.ok(cards >= 3, `expected at least 3 full Agent Card examples, found ${cards}`);
});
