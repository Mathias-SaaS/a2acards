// Inline script for the homepage that forwards old SPA links (/?tab=..., /?card=...).

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

/**
 * Returns the body of the homepage redirect script.
 * A /?card=<slug> link goes straight to /cards/<slug>/ only when that slug has a generated
 * card page, keeping any other query parameters and the hash. Retired or unknown slugs keep the old fallback: the directory, with the query kept.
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
      const withQuery = (path) => {
        const query = params.toString();
        return path + (query ? "?" + query : "") + location.hash;
      };
      if (!tab && card && cardPages.has(card)) {
        // Only the consumed card parameter goes; attribution and other parameters stay.
        params.delete("card");
        location.replace(withQuery("/cards/" + card + "/"));
      } else {
        const destination = destinations.get(tab) ?? (card ? "/directory/" : null);
        if (destination) {
          params.delete("tab");
          location.replace(withQuery(destination));
        }
      }
    `;
}
