import assert from "node:assert/strict";
import test from "node:test";
import { clampPage, readDirectoryFilters, writeDirectoryFilters } from "../src/lib/directory-url.js";

const options = { categories: ["Developer", "Enterprise"], bindings: ["JSONRPC", "GRPC", "HTTP+JSON"] };

test("directory filters round-trip through the URL", () => {
  const params = new URLSearchParams("q=travel&category=Developer&binding=GRPC&v1=1&reachable=1&page=3");
  const filters = readDirectoryFilters(params, options);
  assert.equal(filters.category, "Developer");
  assert.equal(filters.binding, "GRPC");
  assert.equal(filters.reachable, true);
  assert.equal(filters.streaming, false);
  assert.equal(filters.page, 3);
  const out = new URLSearchParams();
  writeDirectoryFilters(out, filters);
  assert.equal(out.toString(), "q=travel&category=Developer&binding=GRPC&v1=1&reachable=1&page=3");
});

test("unknown filter values fall back to defaults", () => {
  const filters = readDirectoryFilters(new URLSearchParams("category=Nope&binding=SOAP&page=-4&v1=true"), options);
  assert.equal(filters.category, "All");
  assert.equal(filters.binding, null);
  assert.equal(filters.page, 1);
  assert.equal(filters.v1, false);
});

test("a shared page link past the last page opens the last page, and paging starts from there", () => {
  // The link was shared at page 9, but the filtered list now has 2 pages.
  const linked = readDirectoryFilters(new URLSearchParams("v1=1&page=9"), options).page;
  const safePage = clampPage(linked, 2);
  assert.equal(safePage, 2);
  const out = new URLSearchParams();
  writeDirectoryFilters(out, { ...readDirectoryFilters(new URLSearchParams("v1=1"), options), page: safePage });
  assert.equal(out.get("page"), "2");
  // Previous goes to page 1, not to page 8.
  assert.equal(clampPage(safePage - 1, 2), 1);
  assert.equal(clampPage(safePage + 1, 2), 2);
  assert.equal(clampPage(5, 0), 1);
});
