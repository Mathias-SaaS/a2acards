// Facts, summary text and structured data for the static card pages.
// Everything here comes from the card itself and the schema check, never from crawl timing,
// so a card page's SEO fingerprint only changes when the card changes.

import { SITE_ORIGIN } from "./seo-index.mjs";
import { publisherSkills } from "../src/lib/publisher-data.js";

const SCHEME_LABELS = {
  apiKeySecurityScheme: "API key",
  httpAuthSecurityScheme: "HTTP authentication",
  oauth2SecurityScheme: "OAuth 2.0",
  openIdConnectSecurityScheme: "OpenID Connect",
  mtlsSecurityScheme: "mutual TLS",
};

const LEGACY_SCHEME_LABELS = {
  apikey: "API key",
  http: "HTTP authentication",
  oauth2: "OAuth 2.0",
  openidconnect: "OpenID Connect",
  mutualtls: "mutual TLS",
};

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const text = cleanText(value);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/** Human labels for the authentication schemes a card declares (v1.0 or v0.3 shapes). */
export function securitySchemeLabels(card) {
  if (!isRecord(card?.securitySchemes)) return [];
  const labels = [];
  for (const scheme of Object.values(card.securitySchemes)) {
    if (!isRecord(scheme)) continue;
    const v1Key = Object.keys(SCHEME_LABELS).find((key) => isRecord(scheme[key]));
    if (v1Key === "httpAuthSecurityScheme" && /^bearer$/i.test(cleanText(scheme[v1Key].scheme))) {
      labels.push("HTTP Bearer token");
    } else if (v1Key) {
      labels.push(SCHEME_LABELS[v1Key]);
    } else if (typeof scheme.type === "string") {
      const label = LEGACY_SCHEME_LABELS[scheme.type.toLowerCase()];
      if (label === "HTTP authentication" && /^bearer$/i.test(cleanText(scheme.scheme))) labels.push("HTTP Bearer token");
      else if (label) labels.push(label);
    }
  }
  return uniqueStrings(labels);
}

function joinList(items) {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function truncate(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

function textOrNull(value) {
  const text = cleanText(value);
  return text || null;
}

/**
 * The interfaces exactly as the card declares them, keeping each binding with its version and
 * noting values the card leaves out (a client or this site would otherwise assume a default).
 * @returns {Array<{binding: string | null, version: string | null}>}
 */
export function declaredInterfaces(card) {
  if (!isRecord(card)) return [];
  if (Array.isArray(card.supportedInterfaces) && card.supportedInterfaces.length > 0) {
    return card.supportedInterfaces
      .filter((iface) => isRecord(iface) && cleanText(iface.url))
      .map((iface) => ({ binding: textOrNull(iface.protocolBinding), version: textOrNull(iface.protocolVersion) }));
  }
  const out = [];
  if (cleanText(card.url)) {
    out.push({ binding: textOrNull(card.preferredTransport), version: textOrNull(card.protocolVersion) });
  }
  if (Array.isArray(card.additionalInterfaces)) {
    for (const iface of card.additionalInterfaces) {
      if (!isRecord(iface) || !cleanText(iface.url)) continue;
      out.push({
        binding: textOrNull(iface.transport) || textOrNull(iface.protocolBinding),
        version: textOrNull(iface.protocolVersion) || textOrNull(card.protocolVersion),
      });
    }
  }
  return out;
}

/** Groups declared interfaces by binding, keeping the versions declared for that binding. */
function interfaceGroups(declared) {
  const groups = new Map();
  for (const { binding, version } of declared) {
    const key = binding ?? "";
    if (!groups.has(key)) groups.set(key, { binding, versions: [], versionMissing: false });
    const group = groups.get(key);
    if (version) {
      if (!group.versions.includes(version)) group.versions.push(version);
    } else {
      group.versionMissing = true;
    }
  }
  return [...groups.values()];
}

function describeInterfaceGroup({ binding, versions, versionMissing }) {
  const name = binding ?? "an interface with no declared binding";
  const versionText = versions.length ? `A2A ${joinList(versions)}` : "";
  if (versionText && versionMissing) return `${name} (${versionText}, plus an entry with no declared version)`;
  if (versionText) return `${name} (${versionText})`;
  return `${name} (no declared protocol version)`;
}

/**
 * Collects the facts used on a card page.
 * @param {object} entry registry entry
 * @param {{valid: boolean, errors: unknown[], warnings: unknown[], detectedVersion: string} | null} validation
 */
export function cardFacts(entry, validation) {
  const card = entry.card || {};
  const skills = publisherSkills(card);
  const capabilities = isRecord(card.capabilities) ? card.capabilities : {};
  const declared = declaredInterfaces(card);
  return {
    name: cleanText(card.name) || entry.slug,
    org: cleanText(card.provider?.organization),
    // skillCount is every declared skill object; skillNames is only a de-duplicated display list,
    // since distinct skill IDs may share a name.
    skillCount: skills.length,
    skillNames: uniqueStrings(skills.map((skill) => cleanText(skill.name) || cleanText(skill.id))),
    tags: uniqueStrings(skills.flatMap((skill) => (Array.isArray(skill.tags) ? skill.tags : []))),
    bindings: uniqueStrings(declared.map((iface) => iface.binding)),
    interfaceGroups: interfaceGroups(declared),
    inputModes: uniqueStrings(Array.isArray(card.defaultInputModes) ? card.defaultInputModes : []),
    outputModes: uniqueStrings(Array.isArray(card.defaultOutputModes) ? card.defaultOutputModes : []),
    streaming: capabilities.streaming === true,
    pushNotifications: capabilities.pushNotifications === true,
    extendedCard: capabilities.extendedAgentCard === true || card.supportsAuthenticatedExtendedCard === true,
    auth: securitySchemeLabels(card),
    signed: Array.isArray(card.signatures) && card.signatures.length > 0,
    mcpOnly: Boolean(entry.mcpUrl),
    validation,
  };
}

/** Plain sentences that describe the card, for the "At a glance" block. */
export function cardSummarySentences(facts) {
  if (facts.mcpOnly) {
    return [
      `${facts.name} is listed as an MCP-only agent${facts.org ? ` from ${facts.org}` : ""}. It publishes a discovery document but no A2A service interface.`,
    ];
  }
  const sentences = [];
  const { skillCount, skillNames } = facts;
  const skillWord = skillCount === 1 ? "skill" : "skills";
  let skillPart = "declares no skills";
  if (skillCount && skillNames.length === skillCount && skillCount <= 3) {
    skillPart = `declares ${skillCount} ${skillWord} (${joinList(skillNames)})`;
  } else if (skillCount && skillNames.length) {
    skillPart = `declares ${skillCount} ${skillWord}, including ${joinList(skillNames.slice(0, 3))}`;
  } else if (skillCount) {
    skillPart = `declares ${skillCount} ${skillWord}`;
  }
  sentences.push(`${facts.name} is an A2A agent that ${skillPart}.`);
  // provider.organization is a claim in the card, not a verified owner, so attribute it as declared.
  if (facts.org && facts.org.toLowerCase() !== facts.name.toLowerCase()) {
    sentences.push(`The card names ${facts.org} as its declared publisher.`);
  }

  if (facts.interfaceGroups.length) {
    sentences.push(
      `The card advertises ${joinList(facts.interfaceGroups.map(describeInterfaceGroup))}.`
    );
  }

  const modes = [];
  if (facts.inputModes.length) modes.push(`accepts ${joinList(facts.inputModes.slice(0, 4))}`);
  if (facts.outputModes.length) modes.push(`returns ${joinList(facts.outputModes.slice(0, 4))}`);
  if (modes.length) sentences.push(`By default it ${modes.join(" and ")}.`);

  const capabilities = [];
  if (facts.streaming) capabilities.push("streaming");
  if (facts.pushNotifications) capabilities.push("push notifications");
  if (facts.extendedCard) capabilities.push("an authenticated extended Agent Card");
  sentences.push(
    capabilities.length
      ? `The card says it supports ${joinList(capabilities)}.`
      : "The card does not declare streaming, push notifications, or an extended Agent Card."
  );

  sentences.push(
    facts.auth.length
      ? `Declared authentication: ${joinList(facts.auth)}.`
      : "It declares no authentication scheme."
  );

  if (facts.validation) {
    const { valid, errors, warnings, detectedVersion } = facts.validation;
    if (valid && warnings.length === 0) {
      sentences.push(`The card passes the A2A v1.0 schema check${facts.signed ? " and includes a signature" : ""}.`);
    } else if (valid) {
      sentences.push(`The card passes the A2A v1.0 schema check with ${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"}.`);
    } else {
      const shape = detectedVersion === "0.3-legacy" ? "uses the v0.3 format and " : detectedVersion === "mixed" ? "mixes v0.3 and v1.0 fields and " : "";
      sentences.push(`The card ${shape}does not pass the A2A v1.0 schema check (${errors.length} ${errors.length === 1 ? "error" : "errors"}).`);
    }
  }
  sentences.push(
    "This summary comes from the publisher's declarations in the card; the checks shown on this page cover the discovery URL and the A2A v1.0 schema."
  );
  return sentences;
}

/** Page title and meta description. */
export function cardMeta(facts, cardDescription) {
  const label = facts.mcpOnly ? "MCP discovery listing" : "A2A Agent Card";
  const title = `${truncate(facts.name, 60)}: ${label} | a2acards.com`;
  const lead = truncate(cleanText(cardDescription) || `${facts.name} on the A2A directory.`, 110);
  let tail;
  if (facts.mcpOnly) {
    tail = "MCP endpoint and discovery details.";
  } else {
    const parts = [];
    if (facts.skillCount) parts.push(`${facts.skillCount} ${facts.skillCount === 1 ? "skill" : "skills"}`);
    if (facts.bindings.length) parts.push(facts.bindings.join(", "));
    if (facts.validation?.valid) parts.push("A2A v1.0 valid");
    tail = parts.length ? `${parts.join(" · ")}.` : "Interfaces, skills, and schema check.";
  }
  const leadWithStop = /[.!?…]$/.test(lead) ? lead : `${lead}.`;
  return { title, description: `${leadWithStop} ${tail}` };
}

/** schema.org @graph for a card page. */
export function cardJsonLd({ entry, facts, canonicalUrl, title, description, categoryName, categoryUrl, providerUrl, orgName }) {
  const card = entry.card || {};
  const agentId = `${canonicalUrl}#agent`;
  const app = {
    "@type": "SoftwareApplication",
    "@id": agentId,
    name: facts.name,
    description: cleanText(card.description) || description,
    applicationCategory: categoryName,
    softwareVersion: cleanText(card.version) || "1.0.0",
    url: canonicalUrl,
    ...(facts.mcpOnly ? {} : { operatingSystem: "Agent2Agent (A2A) Protocol" }),
    ...(facts.skillNames.length ? { featureList: facts.skillNames.slice(0, 20) } : {}),
    ...(facts.tags.length ? { keywords: facts.tags.slice(0, 20).join(", ") } : {}),
    publisher: {
      "@type": "Organization",
      name: orgName,
      ...(providerUrl ? { url: providerUrl } : {}),
    },
  };
  const breadcrumb = {
    "@type": "BreadcrumbList",
    "@id": `${canonicalUrl}#breadcrumb`,
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "Directory", item: `${SITE_ORIGIN}/directory/` },
      { "@type": "ListItem", position: 3, name: categoryName, item: categoryUrl },
      { "@type": "ListItem", position: 4, name: facts.name, item: canonicalUrl },
    ],
  };
  const page = {
    "@type": "WebPage",
    "@id": canonicalUrl,
    url: canonicalUrl,
    name: title,
    description,
    inLanguage: "en",
    isPartOf: { "@type": "WebSite", "@id": `${SITE_ORIGIN}/#website`, name: "a2acards.com", url: `${SITE_ORIGIN}/` },
    breadcrumb: { "@id": breadcrumb["@id"] },
    mainEntity: { "@id": agentId },
  };
  return { "@context": "https://schema.org", "@graph": [page, app, breadcrumb] };
}
