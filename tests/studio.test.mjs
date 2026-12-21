import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadStudioData, renderStudioMarkdown, renderStudioPage } from "../scripts/render-studio.mjs";
import { STUDIO_CONSENT_TEXT } from "../worker/studio-inquiry.js";

const rootDir = path.resolve(import.meta.dirname, "..");

test("studio AI-native service store renders 4 fixed-scope services, acceptance checklists, 4 forms, privacy, and 22 live apps", () => {
  const data = loadStudioData();
  assert.equal(data.apps.length, 22);
  assert.equal(data.services.length, 4);
  assert.equal(data.studio.consentText, STUDIO_CONSENT_TEXT, "frontend and worker consent text must stay identical");
  assert.equal(
    data.apps.some((a) => /koyomi/i.test(a.slug) || /koyomi/i.test(a.name)),
    false,
    "shelved app must not be included",
  );

  const html = renderStudioPage(data);
  assert.doesNotMatch(html, /noindex/i, "published studio page must be indexable");
  assert.doesNotMatch(html, /Local Draft|\(Draft\)/i, "published studio page must omit draft labels");
  assert.doesNotMatch(html, /<(del|s)\b|line-through/i, "must not include fake strikethrough original prices");

  assert.match(html, /<link rel="canonical" href="https:\/\/a2acards\.com\/studio\/" \/>/);
  assert.match(html, /<link rel="alternate" type="text\/markdown" href="\/studio\.md" \/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/a2acards\.com\/studio\/" \/>/);
  const ogImageMatch = html.match(/<meta property="og:image" content="https:\/\/a2acards\.com(\/[^"]+)" \/>/);
  assert.ok(ogImageMatch, "missing og:image meta tag");
  assert.equal(
    fs.existsSync(path.join(rootDir, "public", ogImageMatch[1].replace(/^\//, ""))),
    true,
    `missing og:image asset ${ogImageMatch[1]}`,
  );

  // Verify JSON-LD structured data includes ProfessionalService, Service, Offer, and FAQPage.
  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, "missing JSON-LD script");
  const schemas = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(schemas));
  assert.ok(schemas.some((s) => s["@type"] === "ProfessionalService"));
  assert.ok(schemas.some((s) => s["@type"] === "FAQPage"));
  const serviceSchemas = schemas.filter((s) => s["@type"] === "Service");
  assert.equal(serviceSchemas.length, 4, "expected 4 top-level Service schemas");
  for (const svcSchema of serviceSchemas) {
    assert.ok(Array.isArray(svcSchema.offers) && svcSchema.offers.length === 3);
    for (const offer of svcSchema.offers) {
      assert.equal(offer["@type"], "Offer");
      assert.equal(offer.priceCurrency, "USD");
      assert.match(offer.price, /^\d+$/);
    }
  }

  // Verify all 4 fixed-scope services, prices, checklists, honesty disclosures, and dedicated forms.
  const expectedIds = ["app-store-screenshots", "aso-audit", "landing-seo-geo", "ios-utility-app"];
  assert.deepEqual(
    data.services.map((s) => s.id),
    expectedIds,
  );
  for (const svc of data.services) {
    assert.ok(svc.acceptanceChecklist.length >= 4, `${svc.id} must have machine-verifiable acceptance checks`);
    assert.match(html, new RegExp(`id="pkg-${svc.id}"`));
    assert.match(html, new RegExp(`id="form-${svc.id}"`));
    assert.match(html, new RegExp(`data-service-id="${svc.id}"`));
  }

  assert.match(html, /From US\$35/);
  assert.match(html, /From US\$145/);
  assert.match(html, /From US\$1,200/);
  assert.match(html, /Machine-Verifiable Acceptance Checklist/);
  assert.match(html, /AI Pipeline \+ Engineer Final Review/);
  assert.match(html, /24 hours/i);
  assert.match(html, /appstudio-web-leads-prod/);
  assert.match(html, /id="privacy"/);
  assert.match(html, /partners@a2acards\.com/);
  assert.equal(fs.existsSync(path.join(rootDir, "public", "studio", "studio.js")), true);

  for (const app of data.apps) {
    assert.equal(html.includes(app.appStoreUrl), true, `missing App Store URL for ${app.slug}`);
    const iconDisk = path.join(rootDir, "public", app.icon.replace(/^\//, ""));
    assert.equal(fs.existsSync(iconDisk), true, `missing icon asset ${iconDisk}`);
    for (const shot of app.screenshots || []) {
      const shotDisk = path.join(rootDir, "public", shot.replace(/^\//, ""));
      assert.equal(fs.existsSync(shotDisk), true, `missing screenshot asset ${shotDisk}`);
    }
  }

  const md = renderStudioMarkdown(data);
  assert.match(md, /^# A2A App Studio/);
  assert.match(md, /Machine-Verifiable Acceptance Checklist/);
  assert.match(md, /App Store Screenshots & Preview Video/);
  assert.match(md, /Native iOS Utility App/);
});
