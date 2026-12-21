// Structured service brief intake for https://a2acards.com/studio/.
// Persists briefs to the shared Cloudflare D1 leads database
// (`appstudio-web-leads-prod`) and notifies the studio owner via Cloudflare
// Email Service (`send_email` binding) when configured, degrading gracefully
// to D1-only storage if notification delivery is unavailable.

export const STUDIO_CONSENT_TEXT =
  "I agree that A2A App Studio may store and use these submitted details solely to review scope and email me a fixed-price confirmation within 24 hours. No marketing list, no payment collected here.";

export const MAX_BODY_BYTES = 8192;
const WINDOW_SECONDS = 600;
const MAX_ATTEMPTS_PER_WINDOW = 5;
const FROM_EMAIL = "studio@a2acards.com";
const FROM_NAME = "A2A App Studio";
const RESEND_API_URL = "https://api.resend.com/emails";
const encoder = new TextEncoder();

export const SERVICE_DEFINITIONS = Object.freeze({
  "app-store-screenshots": Object.freeze({
    name: "App Store Screenshots & Preview Video",
    requiresUrl: true,
    tiers: Object.freeze({
      starter: "Starter — 5 Core Screenshots (US$35 · 2 days)",
      standard: "Standard — 8 Screenshots + Preview Video (US$95 · 3 days)",
      "multi-locale": "Multi-Locale — 10 Shots + Video + 3 Extra Locales (US$195 · 5 days)",
    }),
    detailKeys: Object.freeze(["visual_style", "preview_video_source", "extra_locales"]),
  }),
  "aso-audit": Object.freeze({
    name: "App Store Listing & ASO Diagnostic",
    requiresUrl: true,
    tiers: Object.freeze({
      starter: "Starter — 1-Market ASO Diagnostic (US$35 · 2 days)",
      standard: "Full Listing + Paywall Teardown (US$95 · 3 days)",
      "multi-locale": "4-Locale ASO + 5 Store Screenshots (US$195 · 4 days)",
    }),
    detailKeys: Object.freeze(["monetization_model", "competitors", "current_bottleneck"]),
  }),
  "landing-seo-geo": Object.freeze({
    name: "Product Landing Page + Technical SEO & GEO",
    requiresUrl: false,
    tiers: Object.freeze({
      starter: "Starter — 1-Page App/SaaS Landing (US$145 · 3 days)",
      standard: "SEO & GEO Pack + Form Wiring (US$345 · 4 days)",
      premium: "Multi-Page (Up to 4 Pages) + Interactive Tool (US$645 · 6 days)",
    }),
    detailKeys: Object.freeze(["primary_cta", "hosting_target", "existing_copy_status"]),
  }),
  "ios-utility-app": Object.freeze({
    name: "Native iOS Utility App (7-Day Fixed Scope)",
    requiresUrl: false,
    tiers: Object.freeze({
      starter: "Starter — 3-Workflow Offline SwiftUI Utility (US$1,200 · 7 days)",
      standard: "Standard — 4–5 Workflows + PDF Export + StoreKit 2 (US$2,200 · 10 days)",
      bundle: "Launch Bundle — Standard App + SEO Landing + ASO Pack (US$3,200 · 14 days)",
    }),
    detailKeys: Object.freeze(["core_workflows", "native_features", "apple_dev_account"]),
  }),
});

function jsonResponse(status, origin, body, extraHeaders = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      ...extraHeaders,
    },
  });
}

function errorResponse(status, origin, code, message, extraHeaders = {}) {
  return jsonResponse(status, origin, { ok: false, error: code, message }, extraHeaders);
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

async function rateBucketKey(secret, ip) {
  const material = `studio:${ip}`;
  if (secret && secret.trim()) {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret.trim()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return `studio:${hex(await crypto.subtle.sign("HMAC", key, encoder.encode(material)))}`;
  }
  return `studio:${await sha256Hex(material)}`;
}

export function normalizeEmail(value) {
  if (typeof value !== "string" || /[^\x20-\x7e]/.test(value)) return null;
  const email = value.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  const parts = email.split("@");
  if (parts.length !== 2) return null;
  const [local, domain] = parts;
  if (!local || !domain || local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return null;
  }
  if (!/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) {
      return null;
    }
  }
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || (!/^[a-z]+$/.test(tld) && !tld.startsWith("xn--"))) return null;
  return email;
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLength);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function readJsonBody(request) {
  const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json" || !request.body) return null;
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) return null;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function makeReferenceCode(now) {
  const datePart = now.toISOString().slice(0, 10).replaceAll("-", "");
  const rand = hex(crypto.getRandomValues(new Uint8Array(3))).toUpperCase();
  return `STD-${datePart}-${rand}`;
}

function allowedOriginForRequest(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  let parsedOrigin;
  let parsedUrl;
  try {
    parsedOrigin = new URL(origin);
    parsedUrl = new URL(request.url);
  } catch {
    return null;
  }
  if (parsedOrigin.origin === "https://a2acards.com") return parsedOrigin.origin;
  // Allow same-origin localhost/127.0.0.1 requests during local Wrangler tests.
  if (
    parsedOrigin.origin === parsedUrl.origin &&
    (parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1")
  ) {
    return parsedOrigin.origin;
  }
  return null;
}

const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS lead_rate_limits (bucket_key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS studio_service_inquiries (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
    "reference_code TEXT NOT NULL UNIQUE, " +
    "service_id TEXT NOT NULL CHECK (service_id IN ('app-store-screenshots', 'aso-audit', 'landing-seo-geo', 'ios-utility-app')), " +
    "package_tier TEXT NOT NULL, " +
    "contact_name TEXT NOT NULL, " +
    "reply_email TEXT NOT NULL, " +
    "target_market TEXT NOT NULL, " +
    "target_deadline TEXT, " +
    "app_or_product_url TEXT, " +
    "assets_url TEXT, " +
    "project_brief TEXT NOT NULL, " +
    "details_json TEXT NOT NULL, " +
    "country TEXT NOT NULL, " +
    "source_path TEXT NOT NULL, " +
    "consent_text_hash TEXT NOT NULL, " +
    "is_synthetic INTEGER NOT NULL CHECK (is_synthetic IN (0, 1)), " +
    "owner_notified_at TEXT, " +
    "notify_status TEXT, " +
    "created_at TEXT NOT NULL)",
];

async function ensureSchema(db) {
  for (const sql of SCHEMA_STATEMENTS) {
    await db.prepare(sql).run();
  }
}

async function checkRateLimit(db, bucket, nowSeconds) {
  const row = await db
    .prepare(
      "INSERT INTO lead_rate_limits (bucket_key, count, reset_at) VALUES (?, 1, ?) " +
        "ON CONFLICT(bucket_key) DO UPDATE SET " +
        "  count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END, " +
        "  reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END " +
        "WHERE reset_at <= ? OR count < ? " +
        "RETURNING count",
    )
    .bind(bucket, nowSeconds + WINDOW_SECONDS, nowSeconds, nowSeconds, nowSeconds, MAX_ATTEMPTS_PER_WINDOW)
    .first();
  return Boolean(row);
}

export function validateInquiryPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Invalid JSON payload." };
  }
  if (typeof body.company_website === "string" && body.company_website.trim() !== "") {
    return { ok: false, message: "Invalid submission." };
  }
  const serviceId = typeof body.service_id === "string" ? body.service_id.trim() : "";
  if (!Object.hasOwn(SERVICE_DEFINITIONS, serviceId)) {
    return { ok: false, message: "Select a valid fixed-scope service." };
  }
  const service = SERVICE_DEFINITIONS[serviceId];
  const packageTier = typeof body.package_tier === "string" ? body.package_tier.trim() : "";
  if (!Object.hasOwn(service.tiers, packageTier)) {
    return { ok: false, message: "Select a valid package tier for this service." };
  }
  const contactName = cleanText(body.contact_name, 80);
  if (contactName.length < 1) {
    return { ok: false, message: "Enter your name." };
  }
  const replyEmail = normalizeEmail(body.reply_email);
  if (!replyEmail) {
    return { ok: false, message: "Enter a valid reply email address." };
  }
  const targetMarket = cleanText(body.target_market, 120);
  if (targetMarket.length < 2) {
    return { ok: false, message: "Specify your target country, storefront, or language." };
  }
  const targetDeadline = cleanText(body.target_deadline ?? "", 40);
  const appOrProductUrl = cleanText(body.app_or_product_url ?? "", 300);
  if (service.requiresUrl && appOrProductUrl.length < 2) {
    return { ok: false, message: "Share your live App Store link or pre-launch app name." };
  }
  const assetsUrl = cleanText(body.assets_url ?? "", 500);
  const projectBrief = cleanText(body.project_brief, 2000);
  if (projectBrief.length < 10) {
    return { ok: false, message: "Please include at least 10 characters describing your scope and goals." };
  }
  const consentText = typeof body.consent_text === "string" ? body.consent_text.trim() : "";
  if (consentText !== STUDIO_CONSENT_TEXT) {
    return { ok: false, message: "Please confirm the privacy and scope notice before submitting." };
  }
  const sourcePath = "/studio/";

  const rawDetails = body.details && typeof body.details === "object" && !Array.isArray(body.details) ? body.details : {};
  const details = {};
  for (const key of service.detailKeys) {
    if (Object.hasOwn(rawDetails, key) && typeof rawDetails[key] === "string") {
      const cleaned = cleanText(rawDetails[key], 400);
      if (cleaned) details[key] = cleaned;
    }
  }
  if (serviceId === "ios-utility-app" && !details.core_workflows) {
    return { ok: false, message: "Describe the 3–5 core offline workflows you need in your iOS utility app." };
  }

  return {
    ok: true,
    service,
    data: {
      service_id: serviceId,
      package_tier: packageTier,
      package_label: service.tiers[packageTier],
      contact_name: contactName,
      reply_email: replyEmail,
      target_market: targetMarket,
      target_deadline: targetDeadline || null,
      app_or_product_url: appOrProductUrl || null,
      assets_url: assetsUrl || null,
      project_brief: projectBrief,
      details,
      source_path: sourcePath,
      is_synthetic: Number(replyEmail.endsWith(".invalid") || replyEmail.endsWith("@resend.dev")),
    },
  };
}

function buildOwnerEmail(record) {
  const detailLines = Object.entries(record.details).map(([k, v]) => `- ${k}: ${v}`);
  const subject = `[A2A Studio Brief ${record.reference_code}] ${record.service_name} (${record.package_tier})`;
  const text = [
    `New fixed-scope brief submitted on https://a2acards.com/studio/`,
    "",
    `Reference: ${record.reference_code}`,
    `Service: ${record.service_name}`,
    `Package: ${record.package_label}`,
    `Contact: ${record.contact_name} <${record.reply_email}>`,
    `Target Market / Language: ${record.target_market}`,
    `Target Deadline: ${record.target_deadline || "Flexible / not specified"}`,
    `App / Product Link: ${record.app_or_product_url || "Not provided"}`,
    `Assets / Reference URL: ${record.assets_url || "Not provided"}`,
    `Country (CF): ${record.country}`,
    `Submitted At (UTC): ${record.created_at}`,
    ...(detailLines.length ? ["", "Service-Specific Fields:", ...detailLines] : []),
    "",
    "Project Brief:",
    record.project_brief,
    "",
    "Reply directly to this email within 24 hours to confirm scope, acceptance checklist, and payment method.",
  ].join("\n");

  const detailHtml = detailLines.length
    ? `<h3>Service-Specific Fields</h3><ul>${Object.entries(record.details)
        .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</li>`)
        .join("")}</ul>`
    : "";

  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:640px;color:#0c1219;line-height:1.55;">`,
    `<p style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#0a7c59;font-weight:700;margin:0 0 8px;">A2A App Studio · New Fixed-Scope Brief</p>`,
    `<h2 style="margin:0 0 16px;">${escapeHtml(record.service_name)} — ${escapeHtml(record.reference_code)}</h2>`,
    `<table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px;">`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Package</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.package_label)}</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Contact</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.contact_name)} &lt;${escapeHtml(record.reply_email)}&gt;</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Target Market</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.target_market)}</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Deadline</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.target_deadline || "Flexible / not specified")}</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">App / Product</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.app_or_product_url || "Not provided")}</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Assets</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.assets_url || "Not provided")}</td></tr>`,
    `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;font-weight:600;">Country / UTC</td><td style="padding:6px 8px;border-bottom:1px solid #e3e7ee;">${escapeHtml(record.country)} · ${escapeHtml(record.created_at)}</td></tr>`,
    `</table>`,
    detailHtml,
    `<h3>Project Brief</h3>`,
    `<pre style="white-space:pre-wrap;background:#f7f8fa;border:1px solid #e3e7ee;padding:12px 14px;border-radius:8px;font-family:inherit;font-size:14px;">${escapeHtml(record.project_brief)}</pre>`,
    `<p style="font-size:13px;color:#647182;">Reply directly to confirm scope, machine-verifiable acceptance checklist, and payment method within 24 hours.</p>`,
    `</div>`,
  ].join("");

  return { subject, text, html };
}

function sanitizeHeaderValue(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[^\x20-\x7e]/g, " ")
    .trim();
}

export function buildRawMimeEmail({ fromEmail, fromName, to, replyTo, subject, text, messageId, date }) {
  const safeFromName = sanitizeHeaderValue(fromName).replaceAll('"', "'");
  const safeFromEmail = sanitizeHeaderValue(fromEmail);
  const safeTo = sanitizeHeaderValue(to);
  const safeReplyTo = sanitizeHeaderValue(replyTo);
  const safeSubject = sanitizeHeaderValue(subject);
  const safeMessageId = sanitizeHeaderValue(messageId);
  const safeDate = sanitizeHeaderValue(date);
  const normalizedBody = String(text ?? "").replace(/\r?\n/g, "\r\n");
  return [
    `From: "${safeFromName}" <${safeFromEmail}>`,
    `To: <${safeTo}>`,
    `Reply-To: <${safeReplyTo}>`,
    `Subject: ${safeSubject}`,
    `Date: ${safeDate}`,
    `Message-ID: ${safeMessageId}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    "",
    normalizedBody,
  ].join("\r\n");
}

async function loadCloudflareEmailMessage() {
  try {
    const mod = await import("cloudflare:email");
    return typeof mod?.EmailMessage === "function" ? mod.EmailMessage : null;
  } catch {
    return null;
  }
}

async function notifyOwner(env, record) {
  if (record.is_synthetic) {
    return { notified: false, status: "skipped_synthetic" };
  }
  const ownerTo = typeof env.OWNER_NOTIFY_TO === "string" ? env.OWNER_NOTIFY_TO.trim() : "";
  if (!ownerTo) {
    return { notified: false, status: "db_only_no_recipient" };
  }

  const email = buildOwnerEmail(record);

  if (env.OWNER_NOTIFY_EMAIL && typeof env.OWNER_NOTIFY_EMAIL.send === "function") {
    try {
      const EmailMessage = await loadCloudflareEmailMessage();
      if (EmailMessage) {
        const rawMime = buildRawMimeEmail({
          fromEmail: FROM_EMAIL,
          fromName: FROM_NAME,
          to: ownerTo,
          replyTo: record.reply_email,
          subject: email.subject,
          text: email.text,
          messageId: `<${record.reference_code.toLowerCase()}@a2acards.com>`,
          date: new Date(record.created_at).toUTCString(),
        });
        await env.OWNER_NOTIFY_EMAIL.send(new EmailMessage(FROM_EMAIL, ownerTo, rawMime));
        return { notified: true, status: "sent_cf_email" };
      }
      await env.OWNER_NOTIFY_EMAIL.send({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: ownerTo,
        replyTo: record.reply_email,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
      return { notified: true, status: "sent_cf_email" };
    } catch {
      // Fall through to optional Resend fallback or DB-only status.
    }
  }

  const resendKey = typeof env.RESEND_API_KEY === "string" ? env.RESEND_API_KEY.trim() : "";
  if (resendKey) {
    try {
      const res = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${FROM_NAME} <${FROM_EMAIL}>`,
          reply_to: record.reply_email,
          to: [ownerTo],
          subject: email.subject,
          text: email.text,
          html: email.html,
        }),
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return { notified: true, status: "sent_resend" };
    } catch {
      // Degrade cleanly to DB-only storage.
    }
  }

  return { notified: false, status: "db_only_notify_failed" };
}

export async function handleStudioInquiry(request, env) {
  const origin = allowedOriginForRequest(request);

  if (request.method === "OPTIONS") {
    if (!origin) return errorResponse(403, null, "origin_not_allowed", "Origin not allowed.");
    const reqMethod = request.headers.get("Access-Control-Request-Method");
    const reqHeaders =
      request.headers
        .get("Access-Control-Request-Headers")
        ?.toLowerCase()
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean) ?? [];
    if (reqMethod !== "POST" || reqHeaders.some((h) => h !== "content-type")) {
      return errorResponse(403, origin, "preflight_not_allowed", "Preflight not allowed.");
    }
    return jsonResponse(204, origin, null, {
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
    });
  }

  if (request.method !== "POST") {
    return errorResponse(405, origin, "method_not_allowed", "Use POST with application/json.", {
      Allow: "POST, OPTIONS",
    });
  }

  if (!origin) {
    return errorResponse(403, null, "origin_not_allowed", "Submissions are only accepted from a2acards.com.");
  }

  if (!env?.LEADS_DB) {
    return errorResponse(503, origin, "unavailable", "Intake storage is temporarily unavailable.");
  }

  const body = await readJsonBody(request);
  const validated = validateInquiryPayload(body);
  if (!validated.ok) {
    return errorResponse(400, origin, "invalid_submission", validated.message);
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const ip = request.headers.get("CF-Connecting-IP") || "local-dev";
  const country = /^[A-Z]{2}$/.test(request.cf?.country ?? "") ? request.cf.country : "ZZ";

  try {
    await ensureSchema(env.LEADS_DB);
    const bucket = await rateBucketKey(env.RATE_LIMIT_HMAC_KEY, ip);
    const allowed = await checkRateLimit(env.LEADS_DB, bucket, nowSeconds);
    if (!allowed) {
      return errorResponse(
        429,
        origin,
        "rate_limited",
        "Too many brief submissions from this connection. Please wait 10 minutes or email partners@a2acards.com directly.",
        { "Retry-After": String(WINDOW_SECONDS) },
      );
    }

    const referenceCode = makeReferenceCode(now);
    const consentHash = await sha256Hex(STUDIO_CONSENT_TEXT);
    const { data, service } = validated;

    await env.LEADS_DB.prepare(
      "INSERT INTO studio_service_inquiries (" +
        "  reference_code, service_id, package_tier, contact_name, reply_email, target_market, " +
        "  target_deadline, app_or_product_url, assets_url, project_brief, details_json, " +
        "  country, source_path, consent_text_hash, is_synthetic, notify_status, created_at" +
        ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        referenceCode,
        data.service_id,
        data.package_tier,
        data.contact_name,
        data.reply_email,
        data.target_market,
        data.target_deadline,
        data.app_or_product_url,
        data.assets_url,
        data.project_brief,
        JSON.stringify(data.details),
        country,
        data.source_path,
        consentHash,
        data.is_synthetic,
        "pending",
        nowIso,
      )
      .run();

    const notifyResult = await notifyOwner(env, {
      ...data,
      reference_code: referenceCode,
      service_name: service.name,
      country,
      created_at: nowIso,
    });

    await env.LEADS_DB.prepare(
      "UPDATE studio_service_inquiries SET owner_notified_at = ?, notify_status = ? WHERE reference_code = ?",
    )
      .bind(notifyResult.notified ? nowIso : null, notifyResult.status, referenceCode)
      .run();

    return jsonResponse(200, origin, {
      ok: true,
      reference_code: referenceCode,
      service_id: data.service_id,
      package_tier: data.package_tier,
      notified: notifyResult.notified,
      message:
        "Brief received. We will email you within 24 hours to confirm the exact scope, acceptance checklist, and payment method — no payment is collected here.",
    });
  } catch {
    return errorResponse(
      503,
      origin,
      "unavailable",
      "Could not save your brief right now. Please retry shortly or email partners@a2acards.com directly.",
    );
  }
}
