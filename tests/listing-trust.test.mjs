import assert from "node:assert/strict";
import test from "node:test";
import { buildListingTrust, reportListingUrl, safeHttpUrl } from "../src/lib/listing-trust.js";

const checkedAt = "2026-12-08T16:00:00.000Z";
const listing = {
  slug: "community-agent",
  source: "crawled",
  cardUrl: "https://agent.example/.well-known/agent-card.json",
  v1Valid: true,
  card: { supportedInterfaces: [{ url: "https://rpc.example/a2a" }] },
};

test("only the repository's exact curated self-card is first party", () => {
  const selfCard = {
    ...listing,
    slug: "a2acards-registry",
    source: "curated",
    cardUrl: "https://a2acards.com/.well-known/agent-card.json",
  };
  assert.equal(buildListingTrust(selfCard).listing, "first_party");
  for (const alternate of [
    { source: "crawled" },
    { slug: "other-card" },
    { cardUrl: `${selfCard.cardUrl}?alias=1` },
  ]) {
    assert.equal(buildListingTrust({ ...selfCard, ...alternate }).listing, "community");
  }
});

test("publisher claims and legacy verified status do not attest identity or ownership", () => {
  const claims = {
    listing: "first_party",
    discovery: { status: "reachable", checkedAt },
    a2aSchema: "valid",
    endpointOwnership: "verified",
    endpointHosts: ["other.example"],
    reportUrl: "https://other.example/",
  };
  assert.deepEqual(buildListingTrust({
    ...listing,
    status: "verified",
    v1Valid: false,
    trust: claims,
    card: { ...listing.card, trust: claims, v1Valid: true },
  }), {
    listing: "community",
    discovery: { status: "not_checked" },
    a2aSchema: "invalid",
    endpointOwnership: "not_verified",
    endpointHosts: ["rpc.example"],
    reportUrl: reportListingUrl(listing.slug),
  });
});

test("discovery evidence comes from measured crawl status and timestamp", () => {
  const health = { status: "online", lastCheckedAt: checkedAt, httpStatus: 200 };
  assert.deepEqual(buildListingTrust({ ...listing, health }).discovery, {
    status: "reachable",
    checkedAt,
  });
  assert.deepEqual(buildListingTrust({
    ...listing,
    health: { ...health, status: "unreachable", httpStatus: 404 },
  }).discovery, { status: "unreachable", checkedAt });
  assert.deepEqual(buildListingTrust({ ...listing, source: "curated", health }).discovery, {
    status: "not_checked",
  });
  for (const unmeasured of [{ status: "unknown" }, { lastCheckedAt: "invalid" }, { lastCheckedAt: 42 }]) {
    assert.deepEqual(buildListingTrust({
      ...listing,
      health: { ...health, ...unmeasured },
    }).discovery, { status: "not_checked" });
  }
});

test("A2A endpoints contribute unique safe hosts from v1.0 and legacy declarations", () => {
  const v1 = buildListingTrust({
    ...listing,
    card: { supportedInterfaces: [
      { url: "https://rpc.example:8443/a2a" },
      { url: "http://RPC.example/legacy" },
      { url: "https://api.example/x" },
      { url: "https://user:password@private.example/" },
      { url: "javascript:alert(1)" },
      { url: "not a URL" },
    ] },
  });
  assert.equal(v1.a2aSchema, "valid");
  assert.deepEqual(v1.endpointHosts, ["api.example", "rpc.example"]);

  const legacy = buildListingTrust({
    ...listing,
    v1Valid: false,
    card: {
      url: "https://legacy.example/a2a",
      additionalInterfaces: [{ url: "https://alt.example/a2a" }],
    },
  });
  assert.deepEqual(legacy.endpointHosts, ["alt.example", "legacy.example"]);
});

test("MCP-only listings expose their MCP host and no A2A schema result", () => {
  const mcp = buildListingTrust({ ...listing, mcpUrl: "https://mcp.example/connect" });
  assert.equal(mcp.a2aSchema, "not_applicable");
  assert.deepEqual(mcp.endpointHosts, ["mcp.example"]);
  const unsafe = buildListingTrust({ ...listing, mcpUrl: "https://user@private.example/mcp" });
  assert.deepEqual(unsafe.endpointHosts, []);
});

test("safe outbound URLs are absolute HTTP(S) URLs without credentials", () => {
  assert.equal(safeHttpUrl("HTTPS://RPC.example/a2a"), "https://rpc.example/a2a");
  for (const unsafe of [null, false, "/relative", "//example.com", "file:///etc/passwd",
    "javascript:alert(1)", "https://user@rpc.example", "http://:secret@rpc.example"]) {
    assert.equal(safeHttpUrl(unsafe), null);
  }
});

test("reports prefill the canonical listing and reject invalid slugs", () => {
  const report = new URL(reportListingUrl(listing.slug));
  assert.equal(report.origin, "https://github.com");
  assert.equal(report.pathname, "/stliu/a2acards/issues/new");
  assert.equal(report.searchParams.get("template"), "report-listing.yml");
  assert.equal(report.searchParams.get("listing"), "https://a2acards.com/cards/community-agent/");
  assert.equal(report.searchParams.get("title"), "Report listing community-agent");

  const truncatedSlug = "jeroen-janssen-housing-strategy-resident-experience-and-";
  assert.equal(
    new URL(reportListingUrl(truncatedSlug)).searchParams.get("listing"),
    `https://a2acards.com/cards/${truncatedSlug}/`,
  );

  const invalid = new URL(reportListingUrl("../?template=other.yml"));
  assert.equal(invalid.searchParams.get("template"), "report-listing.yml");
  assert.equal(invalid.searchParams.has("listing"), false);
  assert.equal(invalid.searchParams.has("title"), false);
});

test("endpoint hosts include gRPC hostname:port targets but not other bindings' bare addresses", () => {
  const grpcOnly = {
    ...listing,
    card: { supportedInterfaces: [{ url: "grpc.example.com:443", protocolBinding: "GRPC", protocolVersion: "1.0" }] },
  };
  assert.deepEqual(buildListingTrust(grpcOnly).endpointHosts, ["grpc.example.com"]);

  const mixed = {
    ...listing,
    card: {
      supportedInterfaces: [
        { url: "https://rpc.example/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
        { url: "dns:///grpc.example.com:443", protocolBinding: "GRPC", protocolVersion: "1.0" },
        { url: "[::1]:50051", protocolBinding: "GRPC", protocolVersion: "1.0" },
        { url: "bare.example.com:443", protocolBinding: "JSONRPC", protocolVersion: "1.0" },
        { url: "[::::]:443", protocolBinding: "GRPC", protocolVersion: "1.0" },
      ],
    },
  };
  assert.deepEqual(buildListingTrust(mixed).endpointHosts, ["[::1]", "grpc.example.com", "rpc.example"]);
});
