import { validateAgentCard } from "../src/lib/a2a-validator.js";

// Combines curated entries (registry/cards/) with crawled entries
// (registry/crawled/cards.json) the same way for the live registry build
// and for the monthly ecosystem reports, so both count the same cards.

/** Host and path without "www." or trailing slashes, used to spot duplicate discovery URLs. */
export function canonicalCardUrl(raw) {
  try {
    const u = new URL(raw);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return raw;
  }
}

function hasSignatures(entry) {
  return Boolean(entry.signed || (Array.isArray(entry.card?.signatures) && entry.card.signatures.length > 0));
}

/**
 * @param {{ curated?: object[], crawled?: object[], now?: string }} input
 *   curated: registry/cards entries that already passed validateRegistryEntry.
 *   crawled: the `entries` array of registry/crawled/cards.json.
 * @returns {object[]} entries with source, signed, specVersion, v1Valid, errorCount and warningCount set.
 */
export function mergeRegistryEntries({ curated = [], crawled = [], now = new Date().toISOString() } = {}) {
  const entries = [];
  const seenSlugs = new Set();
  const seenUrls = new Set();

  for (const entry of curated) {
    const cardVal = validateAgentCard(entry.card);
    entries.push({
      ...entry,
      source: "curated",
      signed: hasSignatures(entry),
      specVersion: cardVal.detectedVersion,
      v1Valid: cardVal.valid,
      errorCount: cardVal.errors.length,
      warningCount: cardVal.warnings.length,
      health: entry.health || {
        status: "online",
        httpStatus: 200,
        lastCheckedAt: now,
        consecutiveFailures: 0,
        legacyPath: false,
      },
    });
    seenSlugs.add(entry.slug);
    seenUrls.add(canonicalCardUrl(entry.cardUrl));
  }

  for (const raw of crawled) {
    if (seenSlugs.has(raw.slug) || seenUrls.has(canonicalCardUrl(raw.cardUrl))) continue;
    const cardVal = validateAgentCard(raw.card);
    entries.push({
      ...raw,
      source: "crawled",
      signed: hasSignatures(raw),
      specVersion: cardVal.detectedVersion,
      v1Valid: cardVal.valid && !raw.mcpUrl,
      errorCount: cardVal.errors.length,
      warningCount: cardVal.warnings.length,
    });
    seenSlugs.add(raw.slug);
    seenUrls.add(canonicalCardUrl(raw.cardUrl));
  }

  return entries;
}
