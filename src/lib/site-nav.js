// Navigation shared by the pre-rendered pages (scripts/prerender-seo.mjs)
// and the React app (src/components/Header.tsx), so both headers match.

export const SITE_NAV = [
  { key: "home", href: "/", label: "index" },
  { key: "directory", href: "/directory/", label: "agents" },
  { key: "guide", href: "/guides/", label: "learn" },
  { key: "news", href: "/news/", label: "news" },
  { key: "validator", href: "/validator/", label: "validate" },
  { key: "stats", href: "/stats/", label: "stats" },
  { key: "submit", href: "/submit/", label: "submit" },
];

export const SITE_FOOTER_LINKS = [
  { href: "/llms.txt", label: "/llms.txt" },
  { href: "/registry/summary.json", label: "/registry/summary.json" },
  { href: "/.well-known/agent-card.json", label: "/.well-known/agent-card.json" },
  { href: "/news/feed.xml", label: "news rss" },
  { href: "/sitemap.xml", label: "/sitemap.xml" },
  { href: "https://apps.a2acards.com/", label: "A2A App Studio" },
  { href: "https://a2a-protocol.org/latest/specification/", label: "a2a spec ↗", external: true },
  { href: "https://github.com/stliu/a2acards", label: "github ↗", external: true },
];
