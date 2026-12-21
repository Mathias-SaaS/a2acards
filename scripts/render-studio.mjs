import fs from "node:fs";
import path from "node:path";
import { escapeHtml as esc } from "./render-home.mjs";
import { GOOGLE_FONTS_URL } from "../src/lib/site-fonts.js";

const rootDir = path.resolve(import.meta.dirname, "..");

export function loadStudioData() {
  const appsPath = path.join(rootDir, "src", "content", "studio-apps.json");
  const servicesPath = path.join(rootDir, "src", "content", "studio-services.json");
  const appsData = JSON.parse(fs.readFileSync(appsPath, "utf8"));
  const servicesData = JSON.parse(fs.readFileSync(servicesPath, "utf8"));
  return { ...servicesData, apps: appsData.apps, generatedAt: appsData.generatedAt };
}

function mailtoHref(email, subject) {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}`;
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

function renderServiceForm(svc, studio, isDefault) {
  const tierOptions = svc.tiers
    .map(
      (t) =>
        `<option value="${esc(t.id)}">${esc(t.label)} — ${esc(t.priceDisplay)} (${esc(t.turnaround)}, ${esc(t.revisions)})</option>`,
    )
    .join("");

  const extraFieldsHtml = (svc.form.extraFields || [])
    .map((field) => {
      const fieldId = `${svc.id}-${field.name}`;
      if (field.type === "select") {
        const opts = (field.options || [])
          .map((opt) => `<option value="${esc(opt)}">${esc(opt)}</option>`)
          .join("");
        return `
          <div class="st-field">
            <label for="${esc(fieldId)}">${esc(field.label)}</label>
            <select id="${esc(fieldId)}" name="detail_${esc(field.name)}" data-detail-key="${esc(field.name)}">
              ${opts}
            </select>
          </div>`;
      }
      return `
        <div class="st-field">
          <label for="${esc(fieldId)}">${esc(field.label)}</label>
          <input
            type="text"
            id="${esc(fieldId)}"
            name="detail_${esc(field.name)}"
            data-detail-key="${esc(field.name)}"
            maxlength="400"
            ${field.required ? "required" : ""}
            placeholder="${esc(field.placeholder || "")}"
          />
        </div>`;
    })
    .join("");

  return `
    <div
      class="st-form-panel"
      id="panel-${esc(svc.id)}"
      role="tabpanel"
      aria-labelledby="tab-${esc(svc.id)}"
      data-service-panel="${esc(svc.id)}"
      ${isDefault ? "" : "hidden"}
    >
      <form
        class="st-brief-form"
        id="form-${esc(svc.id)}"
        data-studio-form="1"
        data-service-id="${esc(svc.id)}"
        data-api-endpoint="${esc(studio.apiEndpoint)}"
        novalidate
      >
        <div class="st-form-header">
          <div>
            <span class="st-form-kicker">Structured Brief · ${esc(svc.price)}</span>
            <h3>${esc(svc.name)}</h3>
          </div>
          <span class="st-nopay-pill">No upfront payment here</span>
        </div>

        <div class="st-field-grid">
          <div class="st-field">
            <label for="${esc(svc.id)}-name">Your Name *</label>
            <input type="text" id="${esc(svc.id)}-name" name="contact_name" required maxlength="80" autocomplete="name" placeholder="Alex Rivera" />
          </div>
          <div class="st-field">
            <label for="${esc(svc.id)}-email">Reply Email *</label>
            <input type="email" id="${esc(svc.id)}-email" name="reply_email" required maxlength="254" autocomplete="email" placeholder="alex@company.com" />
          </div>
        </div>

        <div class="st-field">
          <label for="${esc(svc.id)}-tier">Fixed-Scope Package Tier *</label>
          <select id="${esc(svc.id)}-tier" name="package_tier" data-tier-select="1" required>
            ${tierOptions}
          </select>
        </div>

        <div class="st-field-grid">
          <div class="st-field">
            <label for="${esc(svc.id)}-url">${esc(svc.form.urlLabel)}</label>
            <input
              type="text"
              id="${esc(svc.id)}-url"
              name="app_or_product_url"
              maxlength="300"
              ${svc.form.urlRequired ? "required" : ""}
              placeholder="${esc(svc.form.urlPlaceholder)}"
            />
          </div>
          <div class="st-field">
            <label for="${esc(svc.id)}-market">Target Country / Storefront / Language *</label>
            <input
              type="text"
              id="${esc(svc.id)}-market"
              name="target_market"
              required
              maxlength="120"
              placeholder="${esc(svc.form.marketPlaceholder)}"
            />
          </div>
        </div>

        <div class="st-field-grid">
          <div class="st-field">
            <label for="${esc(svc.id)}-deadline">Target Deadline (optional)</label>
            <input type="date" id="${esc(svc.id)}-deadline" name="target_deadline" />
          </div>
          <div class="st-field">
            <label for="${esc(svc.id)}-assets">Assets / Reference Link (optional)</label>
            <input
              type="text"
              id="${esc(svc.id)}-assets"
              name="assets_url"
              maxlength="500"
              placeholder="${esc(svc.form.assetsPlaceholder)}"
            />
          </div>
        </div>

        <div class="st-extra-fields">
          ${extraFieldsHtml}
        </div>

        <div class="st-field">
          <label for="${esc(svc.id)}-brief">Project Scope, Goals &amp; Must-Haves *</label>
          <textarea
            id="${esc(svc.id)}-brief"
            name="project_brief"
            rows="4"
            required
            minlength="10"
            maxlength="2000"
            placeholder="${esc(svc.form.briefPlaceholder)}"
          ></textarea>
        </div>

        <div class="st-hp-field" aria-hidden="true">
          <label for="${esc(svc.id)}-hp">Company Website</label>
          <input type="text" id="${esc(svc.id)}-hp" name="company_website" tabindex="-1" autocomplete="off" />
        </div>

        <label class="st-consent-row" for="${esc(svc.id)}-consent">
          <input type="checkbox" id="${esc(svc.id)}-consent" name="consent_checked" required />
          <span data-consent-text="1">${esc(studio.consentText)}</span>
        </label>

        <div class="st-form-actions">
          <button type="submit" class="st-btn st-btn-primary st-submit-btn">Submit Fixed-Scope Brief →</button>
          <span class="st-form-sla">We reply by email within 24h to confirm scope &amp; payment method.</span>
        </div>

        <div class="st-form-status" role="status" aria-live="polite" data-form-status="1"></div>
      </form>
    </div>`;
}

export function renderStudioPage(data = loadStudioData()) {
  const { studio, metrics, transparencyPillars, services, process: steps, privacy, faqs, apps } = data;
  const featured = apps.filter((a) => a.featured);
  const heroApps = [
    apps.find((a) => a.slug === "docshield") || featured[2],
    apps.find((a) => a.slug === "safemethod") || featured[0],
    apps.find((a) => a.slug === "meldclip") || featured[1],
  ].filter(Boolean);

  const canonicalUrl = "https://a2acards.com/studio/";
  const ogImageUrl = "https://a2acards.com/studio/images/safemethod-shot-1.jpg";
  const pageTitle = `${studio.name} — AI-Native Fixed-Price iOS, ASO & SEO Service Store`;

  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      "@id": `${canonicalUrl}#studio`,
      name: studio.name,
      url: canonicalUrl,
      email: studio.email,
      description: studio.tagline,
      image: ogImageUrl,
      priceRange: "$35 - $3,200 USD",
      sameAs: [studio.portfolioHubUrl, studio.a2aSiteUrl],
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "AI-Native Fixed-Scope Services",
        itemListElement: services.map((svc) => ({
          "@type": "OfferCatalog",
          name: svc.name,
          itemListElement: svc.tiers.map((tier) => ({
            "@type": "Offer",
            name: `${svc.name} — ${tier.label}`,
            description: tier.scope,
            price: String(tier.priceUsd),
            priceCurrency: "USD",
            availability: "https://schema.org/InStock",
            url: `${canonicalUrl}#pkg-${svc.id}`,
            itemOffered: {
              "@type": "Service",
              name: svc.name,
              serviceType: svc.name,
              description: svc.summary,
              provider: { "@id": `${canonicalUrl}#studio` },
            },
          })),
        })),
      },
    },
    ...services.map((svc) => ({
      "@context": "https://schema.org",
      "@type": "Service",
      name: svc.name,
      serviceType: svc.name,
      description: `${svc.summary} ${svc.executionNote}`,
      url: `${canonicalUrl}#pkg-${svc.id}`,
      provider: {
        "@type": "Organization",
        name: studio.name,
        url: canonicalUrl,
      },
      offers: svc.tiers.map((tier) => ({
        "@type": "Offer",
        name: tier.label,
        description: tier.scope,
        price: String(tier.priceUsd),
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        url: `${canonicalUrl}#pkg-${svc.id}`,
      })),
    })),
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  const categories = ["All", ...Array.from(new Set(apps.map((a) => a.category)))];

  const metricsHtml = metrics
    .map(
      (m) => `
        <div>
          <div class="st-metric-val">${esc(m.value)}</div>
          <div class="st-metric-label">${esc(m.label)}</div>
        </div>`,
    )
    .join("");

  const pillarsHtml = transparencyPillars
    .map(
      (p) => `
        <article class="st-pillar-card">
          <div class="st-pillar-kicker">${esc(p.kicker)}</div>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.desc)}</p>
        </article>`,
    )
    .join("");

  const servicesHtml = services
    .map((svc, idx) => {
      const primaryCls = idx === 0 ? " is-primary" : "";
      const tiersHtml = svc.tiers
        .map(
          (tier) => `
            <button
              type="button"
              class="st-tier-pill"
              data-select-service="${esc(svc.id)}"
              data-select-tier="${esc(tier.id)}"
            >
              <span class="st-tier-top">
                <span class="st-tier-name">${esc(tier.label)}</span>
                <strong class="st-tier-price">${esc(tier.priceDisplay)}</strong>
              </span>
              <span class="st-tier-meta">${esc(tier.turnaround)} · ${esc(tier.revisions)}</span>
              <span class="st-tier-scope">${esc(tier.scope)}</span>
            </button>`,
        )
        .join("");

      const deliverablesHtml = svc.deliverables.map((d) => `<li>${esc(d)}</li>`).join("");
      const checksHtml = svc.acceptanceChecklist
        .map(
          (item) => `
            <li>
              <span class="st-spec-key">${esc(item.metric)}</span>
              <span class="st-spec-val">${esc(item.check)}</span>
            </li>`,
        )
        .join("");

      return `
        <article class="st-service-card${primaryCls}" id="pkg-${esc(svc.id)}">
          <div class="st-service-top">
            <span class="st-badge">${esc(svc.badge)}</span>
            <span class="st-price-tag">${esc(svc.price)}</span>
          </div>
          <h3>${esc(svc.name)}</h3>
          <p class="st-service-summary">${esc(svc.summary)}</p>
          <div class="st-service-meta">
            <span class="st-meta-chip">Timeline: ${esc(svc.turnaround)}</span>
            <span class="st-meta-chip">${esc(svc.revisions)}</span>
            <span class="st-meta-chip">24h email confirmation</span>
          </div>

          <div class="st-tiers-block">
            <div class="st-sublabel">Fixed-Price Tiers (click any tier to pre-fill brief)</div>
            <div class="st-tiers-list">${tiersHtml}</div>
          </div>

          <div class="st-sublabel">Core Deliverables</div>
          <ul class="st-checklist">${deliverablesHtml}</ul>

          <div class="st-spec-box">
            <div class="st-spec-head">
              <span class="st-spec-dot" aria-hidden="true"></span>
              Machine-Verifiable Acceptance Checklist
            </div>
            <ul class="st-spec-list">${checksHtml}</ul>
          </div>

          <div class="st-honesty-box">
            <strong>AI Pipeline + Engineer Final Review:</strong> ${esc(svc.executionNote)}
          </div>

          <p class="st-exclusions"><strong>Ideal for:</strong> ${esc(svc.idealFor)}. <strong>Outside base scope:</strong> ${esc(svc.exclusions)}</p>

          <div class="st-service-foot">
            <span class="st-range-note">Zero payment collected upfront</span>
            <button
              type="button"
              class="st-btn ${idx === 0 ? "st-btn-primary" : "st-btn-dark"}"
              data-select-service="${esc(svc.id)}"
              data-select-tier="${esc(svc.tiers[0].id)}"
            >Start Brief for This Service →</button>
          </div>
        </article>`;
    })
    .join("");

  const tabsHtml = services
    .map(
      (svc, idx) => `
        <button
          type="button"
          class="st-tab-btn${idx === 0 ? " is-active" : ""}"
          id="tab-${esc(svc.id)}"
          role="tab"
          aria-selected="${idx === 0 ? "true" : "false"}"
          aria-controls="panel-${esc(svc.id)}"
          data-service-tab="${esc(svc.id)}"
        >
          <span class="st-tab-title">${esc(svc.shortTab)}</span>
          <span class="st-tab-price">${esc(svc.price)} · ${esc(svc.tiers[0].turnaround)}</span>
        </button>`,
    )
    .join("");

  const formsHtml = services.map((svc, idx) => renderServiceForm(svc, studio, idx === 0)).join("");

  const defaultService = services[0];
  const defaultTier = defaultService.tiers[0];
  const defaultSidebarChecks = defaultService.acceptanceChecklist
    .map((item) => `<li><strong>${esc(item.metric)}:</strong> ${esc(item.check)}</li>`)
    .join("");

  const studioClientConfig = safeJsonLd({
    consentText: studio.consentText,
    apiEndpoint: studio.apiEndpoint,
    services: services.map((svc) => ({
      id: svc.id,
      name: svc.name,
      executionNote: svc.executionNote,
      acceptanceChecklist: svc.acceptanceChecklist,
      tiers: svc.tiers,
    })),
  });

  const casesHtml = featured
    .map((app) => {
      const shots = (app.screenshots || [])
        .slice(0, 2)
        .map(
          (src, i) => `
            <div class="st-case-phone">
              <img src="${esc(src)}" alt="${esc(app.name)} iPhone App Store screenshot ${i + 1}" loading="lazy" width="600" height="1304" />
            </div>`,
        )
        .join("");
      const techTags = (app.tech || []).map((t) => `<span class="st-tech-tag">${esc(t)}</span>`).join("");
      const extraBtn =
        app.extraUrl && app.extraUrl !== app.siteUrl
          ? `<a class="st-link-pill st-link-pill-ghost" href="${esc(app.extraUrl)}" target="_blank" rel="noopener noreferrer">${esc(app.extraLabel || "Live Demo")} ↗</a>`
          : "";
      return `
        <article class="st-case-card">
          <div class="st-case-screens">${shots}</div>
          <div class="st-case-body">
            <div class="st-case-head">
              <img class="st-app-icon" src="${esc(app.icon)}" alt="${esc(app.name)} icon" loading="lazy" width="52" height="52" />
              <div>
                <h3>${esc(app.fullName)}</h3>
                <div class="st-case-sub">${esc(app.category)} · v${esc(app.version)} · ${esc(app.price)}</div>
              </div>
            </div>
            <p class="st-case-desc">${esc(app.highlight)}</p>
            <div class="st-tech-row">${techTags}</div>
            <div class="st-case-links">
              <a class="st-link-pill" href="${esc(app.appStoreUrl)}" target="_blank" rel="noopener noreferrer">View on App Store ↗</a>
              <a class="st-link-pill st-link-pill-ghost" href="${esc(app.siteUrl)}" target="_blank" rel="noopener noreferrer">Product Site ↗</a>
              ${extraBtn}
            </div>
          </div>
        </article>`;
    })
    .join("");

  const filterBtnsHtml = categories
    .map((cat, idx) => {
      const count = cat === "All" ? apps.length : apps.filter((a) => a.category === cat).length;
      return `<button type="button" class="st-filter-btn${idx === 0 ? " active" : ""}" data-filter="${esc(cat)}">${esc(cat)} (${count})</button>`;
    })
    .join("");

  const catalogHtml = apps
    .map(
      (app) => `
        <article class="st-app-card" data-category="${esc(app.category)}">
          <div class="st-app-card-head">
            <img class="st-app-card-icon" src="${esc(app.icon)}" alt="${esc(app.name)} app icon" loading="lazy" width="44" height="44" />
            <div>
              <h3>${esc(app.name)}</h3>
              <div class="st-app-card-meta">${esc(app.category)} · v${esc(app.version)} · ${esc(app.price)}</div>
            </div>
          </div>
          <p>${esc(app.highlight)}</p>
          <div class="st-app-card-links">
            <a href="${esc(app.appStoreUrl)}" target="_blank" rel="noopener noreferrer">App Store ↗</a>
            <a href="${esc(app.siteUrl)}" target="_blank" rel="noopener noreferrer">Website ↗</a>
          </div>
        </article>`,
    )
    .join("");

  const stepsHtml = steps
    .map(
      (s) => `
        <div class="st-step-card">
          <div class="st-step-num">STEP ${esc(s.step)}</div>
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.desc)}</p>
        </div>`,
    )
    .join("");

  const privacyFieldsHtml = privacy.collectedFields.map((f) => `<li>${esc(f)}</li>`).join("");

  const faqsHtml = faqs
    .map(
      (f) => `
        <div class="st-faq-item">
          <h3>${esc(f.q)}</h3>
          <p>${esc(f.a)}</p>
        </div>`,
    )
    .join("");

  const heroPositions = ["left", "center", "right"];
  const heroPhonesHtml = heroApps
    .map(
      (app, idx) => `
        <div class="st-hero-phone ${heroPositions[idx]}">
          <img src="${esc(app.screenshots[0])}" alt="${esc(app.name)} live iPhone app screen" width="600" height="1304" />
        </div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(pageTitle)}</title>
    <meta name="description" content="${esc(studio.tagline)}" />
    <link rel="canonical" href="${esc(canonicalUrl)}" />
    <link rel="alternate" type="text/markdown" href="/studio.md" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(studio.name)}" />
    <meta property="og:title" content="${esc(pageTitle)}" />
    <meta property="og:description" content="${esc(studio.tagline)}" />
    <meta property="og:url" content="${esc(canonicalUrl)}" />
    <meta property="og:image" content="${esc(ogImageUrl)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(pageTitle)}" />
    <meta name="twitter:description" content="${esc(studio.tagline)}" />
    <meta name="twitter:image" content="${esc(ogImageUrl)}" />
    <script type="application/ld+json">${safeJsonLd(structuredData)}</script>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link rel="stylesheet" href="${esc(GOOGLE_FONTS_URL)}" />
    <link rel="stylesheet" href="/studio/studio.css" />
  </head>
  <body>
    <header class="st-header">
      <div class="st-container st-header-inner">
        <a class="st-brand" href="#top">
          <span class="st-brand-mark">A2</span>
          <span>${esc(studio.name)}</span>
        </a>
        <nav class="st-nav" aria-label="Studio navigation">
          <a href="#services">Service Menu</a>
          <a href="#order">Submit Brief</a>
          <a href="#work">Live Proof</a>
          <a href="#catalog">All 22 Apps</a>
          <a href="#privacy">Privacy &amp; AI Terms</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a class="st-btn st-btn-primary" href="#order">Submit a Brief</a>
      </div>
    </header>

    <main id="top">
      <section class="st-hero">
        <div class="st-container st-hero-grid">
          <div>
            <span class="st-eyebrow"><span class="st-dot" aria-hidden="true"></span> AI-Native Fixed-Scope Service Store</span>
            <h1>Fixed-scope iOS &amp; web services. <span class="st-highlight">Machine-verifiable</span> delivery.</h1>
            <p class="st-hero-lead">${esc(studio.tagline)}</p>
            <div class="st-hero-actions">
              <a class="st-btn st-btn-primary" href="#services">Explore Fixed-Price Menu (From US$35)</a>
              <a class="st-btn st-btn-secondary" href="#order">Submit Structured Brief</a>
            </div>
            <div class="st-metrics">${metricsHtml}</div>
          </div>
          <div class="st-hero-visual" aria-label="Featured live iPhone applications">
            <div class="st-phone-stage">${heroPhonesHtml}</div>
            <div class="st-stage-caption">
              <span><strong>Live on Apple App Store</strong> · 22 Shipped Production Builds</span>
              <span>DocShield · SafeMethod · MeldClip</span>
            </div>
          </div>
        </div>
      </section>

      <section class="st-pillars-band" aria-label="AI-native delivery principles">
        <div class="st-container">
          <div class="st-pillars-grid">${pillarsHtml}</div>
        </div>
      </section>

      <section class="st-section" id="services">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Fixed-Scope Service Menu</div>
              <h2>Four productized services. Objective acceptance specs.</h2>
              <p class="st-section-sub">Every package uses straightforward fixed pricing with zero inflated anchor prices, clear revision limits, and an automated acceptance checklist verified before handoff.</p>
            </div>
          </div>
          <div class="st-services-grid">${servicesHtml}</div>
        </div>
      </section>

      <section class="st-section st-section-alt" id="order">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Structured Project Briefs</div>
              <h2>Select a service and submit your scope</h2>
              <p class="st-section-sub">Each service has its own structured brief form. No payment is collected here — submit your details and we will email you within 24 hours to confirm exact scope, acceptance checklist, and payment method.</p>
            </div>
          </div>

          <div class="st-tabs" role="tablist" aria-label="Choose service brief form">
            ${tabsHtml}
          </div>

          <div class="st-order-grid">
            <div class="st-order-forms">
              ${formsHtml}
              <noscript>
                <p class="st-noscript-note">JavaScript is disabled in your browser. Email your service choice, app URL, target market, and deadline directly to <a href="mailto:${esc(studio.email)}">${esc(studio.email)}</a> and we will reply within 24 hours.</p>
              </noscript>
            </div>

            <aside class="st-order-sidebar" id="brief-sidebar" aria-label="Selected package specification">
              <div class="st-sidebar-kicker">Selected Scope Summary</div>
              <h3 id="sidebar-service-name">${esc(defaultService.name)}</h3>
              <div class="st-sidebar-tier-row">
                <span id="sidebar-tier-label">${esc(defaultTier.label)}</span>
                <strong id="sidebar-tier-price">${esc(defaultTier.priceDisplay)}</strong>
              </div>
              <div class="st-sidebar-meta">
                <span id="sidebar-tier-turnaround">Delivery: ${esc(defaultTier.turnaround)}</span>
                <span id="sidebar-tier-revisions">${esc(defaultTier.revisions)}</span>
              </div>
              <p class="st-sidebar-scope" id="sidebar-tier-scope">${esc(defaultTier.scope)}</p>

              <div class="st-sidebar-spec">
                <div class="st-sidebar-spec-title">Machine-Verifiable Acceptance Checks</div>
                <ul id="sidebar-checks">${defaultSidebarChecks}</ul>
              </div>

              <div class="st-sidebar-note">
                <strong>What happens next:</strong>
                <p>No payment is collected on this page. After you submit, we review your brief and email you within 24 hours with a confirmed fixed scope, delivery date, and payment method.</p>
              </div>

              <div class="st-sidebar-honesty" id="sidebar-honesty">${esc(defaultService.executionNote)}</div>
            </aside>
          </div>
        </div>
      </section>

      <section class="st-section st-section-dark" id="work">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Real Shipped Proof</div>
              <h2>22 live iOS apps on the App Store. Zero concept mockups.</h2>
              <p class="st-section-sub">Every screenshot below comes directly from our own published App Store listings and live product sites. No fabricated client logos or unverified testimonials — inspect the real shipped work yourself.</p>
            </div>
          </div>
          <div class="st-cases-grid">${casesHtml}</div>

          <div class="st-web-proof">
            <div>
              <div class="st-section-kicker">Web, Technical SEO &amp; GEO Proof</div>
              <h3>a2acards.com &amp; 22 Edge-Deployed Product Microsites</h3>
              <p>Beyond native SwiftUI, we build fast static and edge-rendered web applications on Cloudflare Workers — including the live A2A v1.0 Agent Card directory (445+ prerendered SEO pages), structured JSON-LD schema, <code>llms.txt</code> AI discovery files, and interactive field calculators.</p>
              <div class="st-case-links" style="margin-top:18px;">
                <a class="st-link-pill" href="${esc(studio.a2aSiteUrl)}" target="_blank" rel="noopener noreferrer">Visit a2acards.com ↗</a>
                <a class="st-link-pill st-link-pill-ghost" href="${esc(studio.portfolioHubUrl)}" target="_blank" rel="noopener noreferrer">Visit apps.a2acards.com ↗</a>
              </div>
            </div>
            <div class="st-web-proof-stats">
              <div class="st-mini-stat"><strong>445+ Pages</strong><span>Prerendered HTML + JSON-LD + llms.txt on Cloudflare</span></div>
              <div class="st-mini-stat"><strong>22 Live Apps</strong><span>Real Apple App Store builds across utilities &amp; field trades</span></div>
              <div class="st-mini-stat"><strong>11 Locales</strong><span>Multi-market App Store screenshot &amp; metadata execution</span></div>
              <div class="st-mini-stat"><strong>Zero Bloat</strong><span>Clean dependency-light HTML/CSS/Swift you own 100%</span></div>
            </div>
          </div>
        </div>
      </section>

      <section class="st-section st-section-alt" id="catalog">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Complete Published Catalog</div>
              <h2>All 22 Live iOS Apps on the App Store</h2>
              <p class="st-section-sub">Filter by vertical to verify the field compliance PDF apps, property inspection tools, privacy utilities, and consumer apps built and shipped by our studio.</p>
            </div>
          </div>
          <div class="st-filters" role="group" aria-label="Filter apps by category">${filterBtnsHtml}</div>
          <div class="st-catalog-grid" id="catalog-grid">${catalogHtml}</div>
        </div>
      </section>

      <section class="st-section" id="process">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">How Delivery Works</div>
              <h2>From structured brief to verified handoff in four steps</h2>
            </div>
          </div>
          <div class="st-process-grid">${stepsHtml}</div>
        </div>
      </section>

      <section class="st-section st-section-alt" id="privacy">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Privacy, AI Disclosure &amp; Scope Terms</div>
              <h2>How we handle your brief data and AI-assisted delivery</h2>
              <p class="st-section-sub">Plain-language privacy and delivery disclosures before you submit a single field.</p>
            </div>
          </div>
          <div class="st-compliance-grid">
            <article class="st-compliance-card">
              <h3>What Fields We Collect &amp; Why</h3>
              <ul class="st-compliance-list">${privacyFieldsHtml}</ul>
              <p><strong>Purpose:</strong> ${esc(privacy.purpose)}</p>
              <p><strong>Storage &amp; Deletion:</strong> ${esc(privacy.storageAndDeletion)}</p>
            </article>
            <article class="st-compliance-card">
              <h3>AI Production Pipeline, IP &amp; Honest Boundaries</h3>
              <p>${esc(privacy.aiAndIpTerms)}</p>
              <div class="st-boundary-chips">
                <span>AI Pipeline + Senior Engineer Review</span>
                <span>No Ranking / Install Guarantees</span>
                <span>Zero Fake Anchor Prices</span>
                <span>No Upfront Checkout Here</span>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section class="st-section" id="faq">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Common Questions</div>
              <h2>Clear answers before we confirm scope</h2>
            </div>
          </div>
          <div class="st-faq-grid">${faqsHtml}</div>
        </div>
      </section>

      <section class="st-section st-section-alt">
        <div class="st-container">
          <div class="st-cta-band">
            <div>
              <div class="st-section-kicker">Prefer Direct Email?</div>
              <h2>Submit a brief above or email us directly for a 24-hour fixed quote.</h2>
              <p>Include your App Store link or product URL, target market, and preferred package. We reply within 24 hours with scope confirmation and payment options.</p>
            </div>
            <div class="st-cta-actions">
              <a class="st-btn st-btn-primary" href="#order">Open Structured Brief Form</a>
              <a class="st-btn st-btn-secondary" href="${esc(mailtoHref(studio.email, "Fixed-Scope Service Inquiry — A2A App Studio"))}">Email ${esc(studio.email)}</a>
              <button type="button" class="st-btn st-btn-secondary" id="copy-email-btn" data-email="${esc(studio.email)}">Copy Email</button>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="st-footer">
      <div class="st-container st-footer-inner">
        <span>© 2026 ${esc(studio.name)} · AI-Native Fixed-Scope iOS, ASO &amp; SEO Service Store</span>
        <div class="st-footer-links">
          <a href="#privacy">Privacy &amp; AI Terms</a>
          <a href="/studio.md">Markdown / GEO View</a>
          <a href="${esc(studio.portfolioHubUrl)}" target="_blank" rel="noopener noreferrer">apps.a2acards.com</a>
          <a href="${esc(studio.a2aSiteUrl)}" target="_blank" rel="noopener noreferrer">a2acards.com</a>
          <a href="mailto:${esc(studio.email)}">${esc(studio.email)}</a>
        </div>
      </div>
    </footer>

    <script id="studio-config" type="application/json">${studioClientConfig}</script>
    <script src="/studio/studio.js" defer></script>
  </body>
</html>
`;
}

export function renderStudioMarkdown(data = loadStudioData()) {
  const { studio, services, privacy, apps } = data;
  const lines = [
    `# ${studio.name} — AI-Native Fixed-Price Service Store`,
    "",
    `> ${studio.tagline}`,
    "",
    `- URL: https://a2acards.com/studio/`,
    `- Contact: ${studio.email}`,
    `- Execution Model: AI production pipeline execution + senior software engineer final review`,
    `- Payment Flow: Submit a structured brief at https://a2acards.com/studio/#order (no payment collected on site). We email within 24 hours to confirm exact scope, acceptance checklist, and payment method.`,
    `- Guarantees Boundary: We guarantee machine-verifiable technical and asset acceptance checks only; we never promise guaranteed App Store rankings, downloads, or search traffic.`,
    "",
    "## Fixed-Scope Service Menu",
    "",
  ];

  for (const svc of services) {
    lines.push(`### ${svc.name} (${svc.price})`);
    lines.push("");
    lines.push(svc.summary);
    lines.push("");
    lines.push("**Fixed Tiers:**");
    for (const tier of svc.tiers) {
      lines.push(`- **${tier.label}** — ${tier.priceDisplay} | ${tier.turnaround} | ${tier.revisions}: ${tier.scope}`);
    }
    lines.push("");
    lines.push("**Deliverables:**");
    for (const item of svc.deliverables) {
      lines.push(`- ${item}`);
    }
    lines.push("");
    lines.push("**Machine-Verifiable Acceptance Checklist:**");
    for (const check of svc.acceptanceChecklist) {
      lines.push(`- **${check.metric}**: ${check.check}`);
    }
    lines.push("");
    lines.push(`**Execution & Honesty Note:** ${svc.executionNote}`);
    lines.push("");
  }

  lines.push("## Live Production Proof (22 Published iOS Apps)");
  lines.push("");
  for (const app of apps) {
    lines.push(`- **${app.fullName}** (${app.category}, ${app.price}): ${app.highlight} — [App Store](${app.appStoreUrl}) | [Site](${app.siteUrl})`);
  }
  lines.push("");
  lines.push("## Privacy & AI Delivery Terms");
  lines.push("");
  lines.push(`- **Collected fields**: ${privacy.collectedFields.join("; ")}.`);
  lines.push(`- **Purpose**: ${privacy.purpose}`);
  lines.push(`- **Storage & deletion**: ${privacy.storageAndDeletion}`);
  lines.push(`- **AI & IP terms**: ${privacy.aiAndIpTerms}`);
  lines.push("");
  return lines.join("\n");
}
