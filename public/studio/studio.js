(function () {
  const configEl = document.getElementById("studio-config");
  const config = configEl ? JSON.parse(configEl.textContent || "{}") : { services: [] };
  const servicesById = new Map((config.services || []).map((svc) => [svc.id, svc]));

  const tabs = Array.from(document.querySelectorAll("[data-service-tab]"));
  const panels = Array.from(document.querySelectorAll("[data-service-panel]"));

  const sidebarName = document.getElementById("sidebar-service-name");
  const sidebarTierLabel = document.getElementById("sidebar-tier-label");
  const sidebarTierPrice = document.getElementById("sidebar-tier-price");
  const sidebarTurnaround = document.getElementById("sidebar-tier-turnaround");
  const sidebarRevisions = document.getElementById("sidebar-tier-revisions");
  const sidebarScope = document.getElementById("sidebar-tier-scope");
  const sidebarChecks = document.getElementById("sidebar-checks");
  const sidebarHonesty = document.getElementById("sidebar-honesty");

  function updateSidebar(serviceId, tierId) {
    const svc = servicesById.get(serviceId);
    if (!svc) return;
    const tier = svc.tiers.find((t) => t.id === tierId) || svc.tiers[0];
    if (sidebarName) sidebarName.textContent = svc.name;
    if (sidebarTierLabel && tier) sidebarTierLabel.textContent = tier.label;
    if (sidebarTierPrice && tier) sidebarTierPrice.textContent = tier.priceDisplay;
    if (sidebarTurnaround && tier) sidebarTurnaround.textContent = "Delivery: " + tier.turnaround;
    if (sidebarRevisions && tier) sidebarRevisions.textContent = tier.revisions;
    if (sidebarScope && tier) sidebarScope.textContent = tier.scope;
    if (sidebarHonesty) sidebarHonesty.textContent = svc.executionNote;
    if (sidebarChecks) {
      sidebarChecks.replaceChildren();
      for (const item of svc.acceptanceChecklist || []) {
        const li = document.createElement("li");
        const strong = document.createElement("strong");
        strong.textContent = item.metric + ": ";
        li.appendChild(strong);
        li.appendChild(document.createTextNode(item.check));
        sidebarChecks.appendChild(li);
      }
    }
  }

  function activateService(serviceId, tierId, scrollToOrder) {
    if (!servicesById.has(serviceId)) return;
    tabs.forEach((tab) => {
      const active = tab.getAttribute("data-service-tab") === serviceId;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    panels.forEach((panel) => {
      const active = panel.getAttribute("data-service-panel") === serviceId;
      panel.hidden = !active;
    });

    const activeForm = document.getElementById("form-" + serviceId);
    let selectedTier = tierId;
    if (activeForm) {
      const tierSelect = activeForm.querySelector('[data-tier-select="1"]');
      if (tierSelect) {
        if (tierId && Array.from(tierSelect.options).some((o) => o.value === tierId)) {
          tierSelect.value = tierId;
        }
        selectedTier = tierSelect.value;
      }
    }
    updateSidebar(serviceId, selectedTier);

    if (scrollToOrder) {
      const orderSection = document.getElementById("order");
      if (orderSection) {
        orderSection.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const serviceId = tab.getAttribute("data-service-tab");
      if (serviceId) activateService(serviceId, null, false);
    });
  });

  document.querySelectorAll("[data-select-service]").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const serviceId = trigger.getAttribute("data-select-service");
      const tierId = trigger.getAttribute("data-select-tier");
      if (serviceId) activateService(serviceId, tierId, true);
    });
  });

  document.querySelectorAll('[data-studio-form="1"]').forEach((form) => {
    const serviceId = form.getAttribute("data-service-id") || "";
    const endpoint = form.getAttribute("data-api-endpoint") || config.apiEndpoint || "/api/studio-inquiry";
    const tierSelect = form.querySelector('[data-tier-select="1"]');
    const submitBtn = form.querySelector('button[type="submit"]');
    const statusEl = form.querySelector('[data-form-status="1"]');
    const consentEl = form.querySelector('[data-consent-text="1"]');

    if (tierSelect) {
      tierSelect.addEventListener("change", () => {
        updateSidebar(serviceId, tierSelect.value);
      });
    }

    function setStatus(message, kind) {
      if (!statusEl) return;
      statusEl.textContent = message;
      statusEl.classList.remove("is-ok", "is-err");
      if (kind) statusEl.classList.add(kind);
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!submitBtn || submitBtn.disabled) return;
      if (!form.reportValidity()) {
        setStatus("Please fill in the required fields highlighted above.", "is-err");
        return;
      }

      const details = {};
      form.querySelectorAll("[data-detail-key]").forEach((input) => {
        const key = input.getAttribute("data-detail-key");
        const val = typeof input.value === "string" ? input.value.trim() : "";
        if (key && val) details[key] = val;
      });

      const payload = {
        service_id: serviceId,
        package_tier: form.elements.package_tier?.value || "",
        contact_name: (form.elements.contact_name?.value || "").trim(),
        reply_email: (form.elements.reply_email?.value || "").trim(),
        app_or_product_url: (form.elements.app_or_product_url?.value || "").trim(),
        target_market: (form.elements.target_market?.value || "").trim(),
        target_deadline: (form.elements.target_deadline?.value || "").trim(),
        assets_url: (form.elements.assets_url?.value || "").trim(),
        project_brief: (form.elements.project_brief?.value || "").trim(),
        company_website: (form.elements.company_website?.value || "").trim(),
        consent_text: (consentEl?.textContent || config.consentText || "").trim(),
        source_path: "/studio/",
        details,
      };

      const origText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = "Submitting Brief…";
      setStatus("Saving your structured brief…", "");

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          redirect: "error",
          body: JSON.stringify(payload),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.ok) {
          setStatus(
            data?.message ||
              "Could not submit right now. Please check your fields or email partners@a2acards.com directly.",
            "is-err",
          );
          return;
        }
        const savedTier = payload.package_tier;
        form.reset();
        if (tierSelect && savedTier) tierSelect.value = savedTier;
        const ref = data.reference_code ? " (Reference: " + data.reference_code + ")" : "";
        setStatus(
          "Brief received" +
            ref +
            ". We will email you within 24 hours to confirm the exact scope, acceptance checklist, and payment method — no payment is collected on this page.",
          "is-ok",
        );
      } catch {
        setStatus(
          "Network error while submitting your brief. Please try again or email partners@a2acards.com directly.",
          "is-err",
        );
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    });
  });

  // Catalog filter buttons
  const filterButtons = document.querySelectorAll(".st-filter-btn");
  const appCards = document.querySelectorAll("#catalog-grid .st-app-card");
  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const filter = btn.getAttribute("data-filter");
      filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
      appCards.forEach((card) => {
        const match = filter === "All" || card.getAttribute("data-category") === filter;
        card.hidden = !match;
      });
    });
  });

  // Copy email button
  const copyBtn = document.getElementById("copy-email-btn");
  if (copyBtn && navigator.clipboard) {
    copyBtn.addEventListener("click", () => {
      const email = copyBtn.getAttribute("data-email");
      if (!email) return;
      navigator.clipboard.writeText(email).then(() => {
        const orig = copyBtn.textContent;
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = orig;
        }, 1800);
      });
    });
  }
})();
