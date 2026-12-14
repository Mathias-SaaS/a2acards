export const FLAG_PARAMS = ["v1", "reachable", "streaming", "push", "signed"];

/** Keep a page number inside 1..totalPages. */
export function clampPage(page, totalPages) {
  const last = Math.max(1, Math.floor(totalPages) || 1);
  const value = Math.floor(page);
  if (!Number.isFinite(value) || value < 1) return 1;
  return Math.min(value, last);
}

/** Read directory filters from URL search params. Unknown values fall back to defaults. */
export function readDirectoryFilters(params, { categories, bindings }) {
  const category = params.get("category");
  const binding = params.get("binding");
  const page = Number.parseInt(params.get("page") ?? "", 10);
  const filters = {
    q: (params.get("q") ?? "").slice(0, 200),
    category: categories.includes(category) ? category : "All",
    binding: binding && bindings.includes(binding) ? binding : null,
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
  for (const flag of FLAG_PARAMS) filters[flag] = params.get(flag) === "1";
  return filters;
}

/** Write directory filters to URL search params, leaving defaults out. */
export function writeDirectoryFilters(params, filters) {
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.category !== "All") params.set("category", filters.category);
  if (filters.binding) params.set("binding", filters.binding);
  for (const flag of FLAG_PARAMS) {
    if (filters[flag]) params.set(flag, "1");
  }
  if (filters.page > 1) params.set("page", String(filters.page));
}
