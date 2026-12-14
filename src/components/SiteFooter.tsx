import { SITE_FOOTER_LINKS } from "../lib/site-nav.js";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <a href="/" className="site-footer-name">
          a2acards.com
        </a>
        {SITE_FOOTER_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            {...(link.external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {link.label}
          </a>
        ))}
      </div>
    </footer>
  );
}
