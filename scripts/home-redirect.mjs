// Inline script for the homepage that forwards old SPA links (/?tab=..., /?card=...).

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

/**
 * Returns the body of the homepage redirect script.
 * A /?card=<slug> link goes straight to /cards/<slug>/ only when that slug has a generated
 * card page. Retired or unknown slugs keep the old fallback: the directory, with the query kept.
 * @param {string[]} knownSlugs slugs with a generated card page
 */
export function homeRedirectScript(knownSlugs) {
  const slugs = [...new Set(knownSlugs.filter((slug) => typeof slug === "string" && SLUG_RE.test(slug)))].sort();
  return `
      const params = new URLSearchParams(location.search);
      const tab = params.get("tab");
      const destinations = new Map([
        ["directory", "/directory/"],
        ["validator", "/validator/"],
        ["submit", "/submit/"],
      ]);
      const cardPages = new Set(${JSON.stringify(slugs)});
      const card = params.get("card");
      if (!tab && card && cardPages.has(card)) {
        location.replace("/cards/" + card + "/" + location.hash);
      } else {
        const destination = destinations.get(tab) ?? (card ? "/directory/" : null);
        if (destination) {
          params.delete("tab");
          const search = params.size ? "?" + params.toString() : "";
          location.replace(destination + search + location.hash);
        }
      }
    `;
}
