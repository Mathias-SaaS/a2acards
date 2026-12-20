import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadStudioData, renderStudioPage } from "../scripts/render-studio.mjs";

const rootDir = path.resolve(import.meta.dirname, "..");

test("studio portfolio renders all 22 live apps, 4 services, and production SEO metadata", () => {
  const data = loadStudioData();
  assert.equal(data.apps.length, 22);
  assert.equal(data.services.length, 4);
  assert.equal(
    data.apps.some((a) => /koyomi/i.test(a.slug) || /koyomi/i.test(a.name)),
    false,
    "shelved app must not be included"
  );

  const html = renderStudioPage(data);
  assert.doesNotMatch(html, /noindex/i, "published studio page must be indexable");
  assert.doesNotMatch(html, /Local Draft|\(Draft\)/i, "published studio page must omit draft labels");
  assert.match(html, /<link rel="canonical" href="https:\/\/a2acards\.com\/studio\/" \/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/a2acards\.com\/studio\/" \/>/);
  const ogImageMatch = html.match(/<meta property="og:image" content="https:\/\/a2acards\.com(\/[^"]+)" \/>/);
  assert.ok(ogImageMatch, "missing og:image meta tag");
  assert.equal(fs.existsSync(path.join(rootDir, "public", ogImageMatch[1].replace(/^\//, ""))), true, `missing og:image asset ${ogImageMatch[1]}`);
  assert.match(html, /<script type="application\/ld\+json">/);
  assert.match(html, /"ProfessionalService"/);
  assert.match(html, /"FAQPage"/);
  assert.match(html, /7-Day Native iOS Utility App/);
  assert.match(html, /From US\$1,500/);
  assert.match(html, /From US\$500/);
  assert.match(html, /From US\$300/);
  assert.match(html, /From US\$400/);
  assert.match(html, /SafeMethod/);
  assert.match(html, /MeldClip/);
  assert.match(html, /DocShield/);
  assert.match(html, /partners@a2acards\.com/);

  for (const app of data.apps) {
    assert.equal(html.includes(app.appStoreUrl), true, `missing App Store URL for ${app.slug}`);
    const iconDisk = path.join(rootDir, "public", app.icon.replace(/^\//, ""));
    assert.equal(fs.existsSync(iconDisk), true, `missing icon asset ${iconDisk}`);
    for (const shot of app.screenshots || []) {
      const shotDisk = path.join(rootDir, "public", shot.replace(/^\//, ""));
      assert.equal(fs.existsSync(shotDisk), true, `missing screenshot asset ${shotDisk}`);
    }
  }
});
