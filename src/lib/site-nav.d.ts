export interface SiteNavItem {
  key: string;
  href: string;
  label: string;
}

export interface SiteFooterLink {
  href: string;
  label: string;
  external?: boolean;
}

export const SITE_NAV: SiteNavItem[];
export const SITE_FOOTER_LINKS: SiteFooterLink[];
