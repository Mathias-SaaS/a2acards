import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { buildRawMimeEmail, handleStudioInquiry, normalizeEmail, STUDIO_CONSENT_TEXT } from "../worker/studio-inquiry.js";

function createMockD1() {
  const db = new DatabaseSync(":memory:");
  return {
    raw: db,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              const info = db.prepare(sql).run(...params);
              return { success: true, meta: { changes: info.changes } };
            },
            async first() {
              return db.prepare(sql).get(...params) ?? null;
            },
            async all() {
              return { results: db.prepare(sql).all(...params) };
            },
          };
        },
        async run() {
          const info = db.prepare(sql).run();
          return { success: true, meta: { changes: info.changes } };
        },
      };
    },
  };
}

function makeRequest(body, { origin = "https://a2acards.com", method = "POST", ip = "198.51.100.10", contentType = "application/json" } = {}) {
  const headers = new Headers();
  if (origin) headers.set("Origin", origin);
  if (ip) headers.set("CF-Connecting-IP", ip);
  if (contentType) headers.set("Content-Type", contentType);
  return new Request("https://a2acards.com/api/studio-inquiry", {
    method,
    headers,
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

function validPayload(overrides = {}) {
  return {
    service_id: "app-store-screenshots",
    package_tier: "starter",
    contact_name: "Taylor Chen",
    reply_email: "taylor@example.com",
    app_or_product_url: "https://apps.apple.com/us/app/example/id1234567890",
    target_market: "US (en-US)",
    target_deadline: "2027-01-15",
    assets_url: "https://drive.google.com/example",
    project_brief: "Need 5 clean screenshots showing our offline checklist and PDF export workflow.",
    company_website: "",
    consent_text: STUDIO_CONSENT_TEXT,
    source_path: "/studio/",
    details: {
      visual_style: "Clean light editorial (high contrast)",
      preview_video_source: "Starter tier — screenshots only (no video)",
    },
    ...overrides,
  };
}

test("normalizeEmail accepts valid addresses and rejects malformed ones", () => {
  assert.equal(normalizeEmail("  User.Name+tag@Example.COM "), "user.name+tag@example.com");
  assert.equal(normalizeEmail("test@test.invalid"), "test@test.invalid");
  assert.equal(normalizeEmail("not-an-email"), null);
  assert.equal(normalizeEmail("a..b@example.com"), null);
  assert.equal(normalizeEmail("a@localhost"), null);
});

test("buildRawMimeEmail formats CRLF MIME headers and strips header injection newlines", () => {
  const mime = buildRawMimeEmail({
    fromEmail: "studio@a2acards.com",
    fromName: "A2A App Studio",
    to: "owner@example.com",
    replyTo: "client@example.com\r\nBcc: attacker@evil.example",
    subject: "New Brief\nInjected: bad",
    text: "Line 1\nLine 2",
    messageId: "<std-20261221-abc123@a2acards.com>",
    date: "Mon, 21 Dec 2026 12:00:00 GMT",
  });
  assert.match(mime, /^From: "A2A App Studio" <studio@a2acards\.com>\r\n/);
  assert.match(mime, /\r\nReply-To: <client@example\.com Bcc: attacker@evil\.example>\r\n/);
  assert.match(mime, /\r\nSubject: New Brief Injected: bad\r\n/);
  assert.doesNotMatch(mime, /\r\nBcc:/i);
  assert.match(mime, /\r\n\r\nLine 1\r\nLine 2$/);
});

test("handleStudioInquiry stores brief in D1 and sends owner email notification via send_email", async () => {
  const d1 = createMockD1();
  const sentEmails = [];
  const env = {
    LEADS_DB: d1,
    RATE_LIMIT_HMAC_KEY: "test-hmac-secret",
    OWNER_NOTIFY_TO: "owner@example.com",
    OWNER_NOTIFY_EMAIL: {
      async send(msg) {
        sentEmails.push(msg);
        return { messageId: "msg-123" };
      },
    },
  };

  const res = await handleStudioInquiry(makeRequest(validPayload()), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.match(data.reference_code, /^STD-\d{8}-[A-F0-9]{6}$/);
  assert.equal(data.notified, true);
  assert.match(data.message, /24 hours/);

  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, "owner@example.com");
  assert.equal(sentEmails[0].replyTo, "taylor@example.com");
  assert.match(sentEmails[0].subject, new RegExp(data.reference_code));

  const row = d1.raw.prepare("SELECT * FROM studio_service_inquiries WHERE reference_code = ?").get(data.reference_code);
  assert.equal(row.service_id, "app-store-screenshots");
  assert.equal(row.package_tier, "starter");
  assert.equal(row.reply_email, "taylor@example.com");
  assert.equal(row.is_synthetic, 0);
  assert.equal(row.notify_status, "sent_cf_email");
  assert.ok(row.owner_notified_at);
});

test("handleStudioInquiry marks synthetic .invalid emails and skips owner email while storing in D1", async () => {
  const d1 = createMockD1();
  let sendCount = 0;
  const env = {
    LEADS_DB: d1,
    OWNER_NOTIFY_TO: "owner@example.com",
    OWNER_NOTIFY_EMAIL: {
      async send() {
        sendCount += 1;
      },
    },
  };

  const res = await handleStudioInquiry(
    makeRequest(
      validPayload({
        service_id: "ios-utility-app",
        package_tier: "starter",
        reply_email: "qa-smoke@a2acards.invalid",
        app_or_product_url: "",
        details: {
          core_workflows: "1) Checklist, 2) Photo capture, 3) PDF export",
          native_features: "Checklist / Local Storage + Branded PDF Export",
        },
      }),
    ),
    env,
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.notified, false);
  assert.equal(sendCount, 0);

  const row = d1.raw.prepare("SELECT * FROM studio_service_inquiries WHERE reference_code = ?").get(data.reference_code);
  assert.equal(row.is_synthetic, 1);
  assert.equal(row.notify_status, "skipped_synthetic");
});

test("handleStudioInquiry degrades cleanly to D1-only storage when owner notification throws", async () => {
  const d1 = createMockD1();
  const env = {
    LEADS_DB: d1,
    OWNER_NOTIFY_TO: "owner@example.com",
    OWNER_NOTIFY_EMAIL: {
      async send() {
        throw new Error("email service unavailable");
      },
    },
  };

  const res = await handleStudioInquiry(
    makeRequest(validPayload({ service_id: "landing-seo-geo", package_tier: "standard", app_or_product_url: "" })),
    env,
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.notified, false);

  const row = d1.raw.prepare("SELECT * FROM studio_service_inquiries WHERE reference_code = ?").get(data.reference_code);
  assert.equal(row.notify_status, "db_only_notify_failed");
});

test("handleStudioInquiry enforces origin, honeypot, validation, and IP rate limits", async () => {
  const d1 = createMockD1();
  const env = { LEADS_DB: d1 };

  // Bad origin -> 403
  assert.equal((await handleStudioInquiry(makeRequest(validPayload(), { origin: "https://evil.example" }), env)).status, 403);

  // Honeypot filled -> 400
  assert.equal((await handleStudioInquiry(makeRequest(validPayload({ company_website: "https://spam.example" })), env)).status, 400);

  // Wrong consent text -> 400
  assert.equal((await handleStudioInquiry(makeRequest(validPayload({ consent_text: "wrong" })), env)).status, 400);

  // Missing required core_workflows for iOS utility app -> 400
  assert.equal(
    (
      await handleStudioInquiry(
        makeRequest(validPayload({ service_id: "ios-utility-app", package_tier: "starter", details: {} })),
        env,
      )
    ).status,
    400,
  );

  // Rate limit: 5 allowed, 6th returns 429
  for (let i = 0; i < 5; i += 1) {
    const okRes = await handleStudioInquiry(
      makeRequest(validPayload({ reply_email: `lead${i}@test.invalid` }), { ip: "203.0.113.55" }),
      env,
    );
    assert.equal(okRes.status, 200, `attempt ${i + 1} should succeed`);
  }
  const limited = await handleStudioInquiry(
    makeRequest(validPayload({ reply_email: "lead6@test.invalid" }), { ip: "203.0.113.55" }),
    env,
  );
  assert.equal(limited.status, 429);
});
