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

export function renderStudioPage(data = loadStudioData()) {
  const { studio, metrics, services, process: steps, faqs, apps } = data;
  const featured = apps.filter((a) => a.featured);
  const heroApps = [
    apps.find((a) => a.slug === "docshield") || featured[2],
    apps.find((a) => a.slug === "safemethod") || featured[0],
    apps.find((a) => a.slug === "meldclip") || featured[1],
  ].filter(Boolean);
  const canonicalUrl = "https://a2acards.com/studio/";
  const ogImageUrl = "https://a2acards.com/studio/images/safemethod-shot-1.jpg";
  const pageTitle = `${studio.name} — Fixed-Price Native iOS Apps, Landing Pages & Automation`;
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      name: studio.name,
      url: canonicalUrl,
      email: studio.email,
      description: studio.tagline,
      image: ogImageUrl,
      sameAs: [studio.portfolioHubUrl, studio.a2aSiteUrl],
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "Fixed-Price Engineering Services",
        itemListElement: services.map((svc) => ({
          "@type": "Offer",
          itemOffered: {
            "@type": "Service",
            name: svc.name,
            description: svc.summary,
          },
          priceSpecification: {
            "@type": "PriceSpecification",
            priceCurrency: "USD",
            description: svc.priceRange,
          },
        })),
      },
    },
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
        </div>`
    )
    .join("");

  const servicesHtml = services
    .map((svc, idx) => {
      const primaryCls = idx === 0 ? " is-primary" : "";
      const items = svc.deliverables.map((d) => `<li>${esc(d)}</li>`).join("");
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
            <span class="st-meta-chip">Typical range: ${esc(svc.priceRange)}</span>
          </div>
          <ul class="st-checklist">${items}</ul>
          <p class="st-exclusions"><strong>Ideal for:</strong> ${esc(svc.idealFor)}. <strong>Outside base scope:</strong> ${esc(svc.exclusions)}</p>
          <div class="st-service-foot">
            <span class="st-range-note">50% start / 50% delivery</span>
            <a class="st-btn ${idx === 0 ? "st-btn-primary" : "st-btn-dark"}" href="${esc(mailtoHref(studio.email, svc.ctaSubject))}">Request Fixed Quote →</a>
          </div>
        </article>`;
    })
    .join("");

  const casesHtml = featured
    .map((app) => {
      const shots = (app.screenshots || [])
        .slice(0, 2)
        .map(
          (src, i) => `
            <div class="st-case-phone">
              <img src="${esc(src)}" alt="${esc(app.name)} iPhone App Store screenshot ${i + 1}" loading="lazy" width="600" height="1304" />
            </div>`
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
        </article>`
    )
    .join("");

  const stepsHtml = steps
    .map(
      (s) => `
        <div class="st-step-card">
          <div class="st-step-num">STEP ${esc(s.step)}</div>
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.desc)}</p>
        </div>`
    )
    .join("");

  const faqsHtml = faqs
    .map(
      (f) => `
        <div class="st-faq-item">
          <h3>${esc(f.q)}</h3>
          <p>${esc(f.a)}</p>
        </div>`
    )
    .join("");

  const heroPositions = ["left", "center", "right"];
  const heroPhonesHtml = heroApps
    .map(
      (app, idx) => `
        <div class="st-hero-phone ${heroPositions[idx]}">
          <img src="${esc(app.screenshots[0])}" alt="${esc(app.name)} live iPhone app screen" width="600" height="1304" />
        </div>`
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
          <a href="#services">Services &amp; Pricing</a>
          <a href="#work">Shipped Apps</a>
          <a href="#catalog">All 22 Apps</a>
          <a href="#process">Process</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a class="st-btn st-btn-primary" href="${esc(mailtoHref(studio.email, "Project Inquiry — A2A App Studio"))}">Start a Project</a>
      </div>
    </header>

    <main id="top">
      <section class="st-hero">
        <div class="st-container st-hero-grid">
          <div>
            <span class="st-eyebrow"><span class="st-dot" aria-hidden="true"></span> Fixed-Price Engineering Studio</span>
            <h1>We shipped <span class="st-highlight">22 live iOS apps</span>. Yours can launch in 7 days.</h1>
            <p class="st-hero-lead">${esc(studio.tagline)}</p>
            <div class="st-hero-actions">
              <a class="st-btn st-btn-primary" href="#services">Explore Fixed-Price Packages</a>
              <a class="st-btn st-btn-secondary" href="#work">Inspect Live App Store Proof</a>
            </div>
            <div class="st-metrics">${metricsHtml}</div>
          </div>
          <div class="st-hero-visual" aria-label="Featured live iPhone applications">
            <div class="st-phone-stage">${heroPhonesHtml}</div>
            <div class="st-stage-caption">
              <span><strong>Live on Apple App Store</strong> · Verified Production Builds</span>
              <span>DocShield · SafeMethod · MeldClip</span>
            </div>
          </div>
        </div>
      </section>

      <section class="st-section" id="services">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Productized Services</div>
              <h2>Transparent scope. Fixed price. Fast delivery.</h2>
              <p class="st-section-sub">Every package includes clear deliverables, a concrete calendar deadline, two revision rounds, and 100% source code ownership upon delivery.</p>
            </div>
          </div>
          <div class="st-services-grid">${servicesHtml}</div>
          <div class="st-guarantees">
            <div class="st-guarantee-item"><strong>100% IP &amp; Git Ownership</strong>Full repository transfer with clean, maintainable native code and documentation.</div>
            <div class="st-guarantee-item"><strong>Milestone Protection</strong>50% at kickoff, 50% on verified delivery — direct invoice, Upwork, or Contra escrow.</div>
            <div class="st-guarantee-item"><strong>Zero Retainer Lock-In</strong>Buy exactly the build or optimization pack you need without recurring agency fees.</div>
            <div class="st-guarantee-item"><strong>Production Tested</strong>Backed by the same shipping pipeline powering 22 approved Apple App Store releases.</div>
          </div>
        </div>
      </section>

      <section class="st-section st-section-dark" id="work">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Selected Production Proof</div>
              <h2>Real apps. Live App Store links. Zero mockups.</h2>
              <p class="st-section-sub">Every screenshot below comes directly from our published App Store listings. Click through to inspect live store pages, product microsites, and interactive tools.</p>
            </div>
          </div>
          <div class="st-cases-grid">${casesHtml}</div>

          <div class="st-web-proof">
            <div>
              <div class="st-section-kicker">Web, Technical SEO &amp; Agent Automation Proof</div>
              <h3>a2acards.com &amp; 22 Edge-Deployed Product Microsites</h3>
              <p>Beyond native SwiftUI, we build fast static and edge-rendered web applications on Cloudflare Workers — including the live A2A v1.0 Agent Card registry, schema validator, automated daily crawler, structured JSON-LD SEO pages, and interactive trade calculators.</p>
              <div class="st-case-links" style="margin-top:18px;">
                <a class="st-link-pill" href="${esc(studio.a2aSiteUrl)}" target="_blank" rel="noopener noreferrer">Visit a2acards.com ↗</a>
                <a class="st-link-pill st-link-pill-ghost" href="${esc(studio.portfolioHubUrl)}" target="_blank" rel="noopener noreferrer">Visit apps.a2acards.com ↗</a>
              </div>
            </div>
            <div class="st-web-proof-stats">
              <div class="st-mini-stat"><strong>22 Sites</strong><span>Deployed on Cloudflare Workers with JSON-LD &amp; llms.txt</span></div>
              <div class="st-mini-stat"><strong>Daily Bots</strong><span>Automated discovery crawlers, scoring &amp; health checks</span></div>
              <div class="st-mini-stat"><strong>11 Locales</strong><span>App Store metadata &amp; paywall localization experience</span></div>
              <div class="st-mini-stat"><strong>Sub-Second</strong><span>Zero-bloat HTML/CSS landing pages built for organic traffic</span></div>
            </div>
          </div>
        </div>
      </section>

      <section class="st-section st-section-alt" id="catalog">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Complete Catalog</div>
              <h2>All 22 Live iOS Apps on the App Store</h2>
              <p class="st-section-sub">Filter by vertical to verify the breadth of field compliance tools, property inspection PDF generators, privacy utilities, and consumer apps shipped through our pipeline.</p>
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
              <div class="st-section-kicker">How We Work</div>
              <h2>From brief to live delivery in four structured steps</h2>
            </div>
          </div>
          <div class="st-process-grid">${stepsHtml}</div>
        </div>
      </section>

      <section class="st-section st-section-alt" id="faq">
        <div class="st-container">
          <div class="st-section-head">
            <div>
              <div class="st-section-kicker">Common Questions</div>
              <h2>Clear answers before we write a line of code</h2>
            </div>
          </div>
          <div class="st-faq-grid">${faqsHtml}</div>
        </div>
      </section>

      <section class="st-section">
        <div class="st-container">
          <div class="st-cta-band">
            <div>
              <div class="st-section-kicker">Ready to Ship?</div>
              <h2>Tell us what you need built. Get a fixed quote in 24 hours.</h2>
              <p>Share a short brief, a link to your current app or website, and your target timeline. We respond directly with exact scope, fixed price, and start date.</p>
            </div>
            <div class="st-cta-actions">
              <a class="st-btn st-btn-primary" href="${esc(mailtoHref(studio.email, "Fixed-Price Project Inquiry"))}">Email ${esc(studio.email)}</a>
              <button type="button" class="st-btn st-btn-secondary" id="copy-email-btn" data-email="${esc(studio.email)}">Copy Email</button>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="st-footer">
      <div class="st-container st-footer-inner">
        <span>© 2026 ${esc(studio.name)} · Fixed-Price Native iOS Apps, Web &amp; Automation</span>
        <div class="st-footer-links">
          <a href="${esc(studio.portfolioHubUrl)}" target="_blank" rel="noopener noreferrer">apps.a2acards.com</a>
          <a href="${esc(studio.a2aSiteUrl)}" target="_blank" rel="noopener noreferrer">a2acards.com</a>
          <a href="mailto:${esc(studio.email)}">${esc(studio.email)}</a>
        </div>
      </div>
    </footer>

    <script>
      (function () {
        const buttons = document.querySelectorAll(".st-filter-btn");
        const cards = document.querySelectorAll("#catalog-grid .st-app-card");
        buttons.forEach((btn) => {
          btn.addEventListener("click", () => {
            const filter = btn.getAttribute("data-filter");
            buttons.forEach((b) => b.classList.toggle("active", b === btn));
            cards.forEach((card) => {
              const match = filter === "All" || card.getAttribute("data-category") === filter;
              card.hidden = !match;
            });
          });
        });

        const copyBtn = document.getElementById("copy-email-btn");
        if (copyBtn && navigator.clipboard) {
          copyBtn.addEventListener("click", () => {
            const email = copyBtn.getAttribute("data-email");
            navigator.clipboard.writeText(email).then(() => {
              const orig = copyBtn.textContent;
              copyBtn.textContent = "Copied!";
              setTimeout(() => { copyBtn.textContent = orig; }, 1800);
            });
          });
        }
      })();
    </script>
  </body>
</html>
`;
}
