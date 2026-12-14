import { extractInterfaces, parseGrpcTarget } from "./a2a-validator.js";

const SITE_ORIGIN = "https://a2acards.com";
const SELF_CARD_URL = `${SITE_ORIGIN}/.well-known/agent-card.json`;
const REPORT_FORM_URL = "https://github.com/stliu/a2acards/issues/new?template=report-listing.yml";
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function parseSafeHttpUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}

export function safeHttpUrl(value) {
  return parseSafeHttpUrl(value)?.href ?? null;
}

export function reportListingUrl(slug) {
  const report = new URL(REPORT_FORM_URL);
  if (typeof slug === "string" && SLUG_RE.test(slug)) {
    report.searchParams.set("listing", `${SITE_ORIGIN}/cards/${slug}/`);
    report.searchParams.set("title", `Report listing ${slug}`);
  }
  return report.href;
}

function discoveryEvidence(entry) {
  const { health } = entry;
  if (
    entry.source !== "crawled" ||
    (health?.status !== "online" && health?.status !== "unreachable") ||
    typeof health.lastCheckedAt !== "string" ||
    !Number.isFinite(Date.parse(health.lastCheckedAt))
  ) {
    return { status: "not_checked" };
  }
  return {
    status: health.status === "online" ? "reachable" : "unreachable",
    checkedAt: health.lastCheckedAt,
  };
}

export function buildListingTrust(entry) {
  const isFirstParty =
    entry.source === "curated" && entry.slug === "a2acards-registry" && entry.cardUrl === SELF_CARD_URL;
  const endpoints = entry.mcpUrl
    ? [{ url: entry.mcpUrl, protocolBinding: "" }]
    : extractInterfaces(entry.card);
  const endpointHosts = new Set();
  for (const { url: value, protocolBinding } of endpoints) {
    const url = parseSafeHttpUrl(value);
    if (url) {
      endpointHosts.add(url.hostname);
      continue;
    }
    const grpcTarget = protocolBinding === "GRPC" ? parseGrpcTarget(value) : null;
    if (grpcTarget) endpointHosts.add(grpcTarget.host);
  }

  return {
    listing: isFirstParty ? "first_party" : "community",
    discovery: discoveryEvidence(entry),
    a2aSchema: entry.mcpUrl ? "not_applicable" : entry.v1Valid === true ? "valid" : "invalid",
    endpointOwnership: "not_verified",
    endpointHosts: [...endpointHosts].sort(),
    reportUrl: reportListingUrl(entry.slug),
  };
}
