import { SITE_NAV } from "../lib/site-nav.js";

export type AppTab = "home" | "directory" | "validator" | "submit";

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  totalCards: number;
}

const APP_TABS: ReadonlySet<string> = new Set(["directory", "validator", "submit"]);

export function Header({ activeTab, onSelectTab, totalCards }: HeaderProps) {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <a href="/" className="site-logo" aria-current={activeTab === "home" ? "page" : undefined}>
          a2acards<span>_</span>
        </a>

        <nav className="site-nav" aria-label="Primary">
          {SITE_NAV.map((item) => {
            const isActive = activeTab === item.key;
            const count =
              item.key === "directory" ? <span className="site-nav-count">{totalCards}</span> : null;
            if (APP_TABS.has(item.key)) {
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelectTab(item.key as AppTab)}
                >
                  {item.label}
                  {count}
                </button>
              );
            }
            return (
              <a key={item.key} href={item.href} aria-current={isActive ? "page" : undefined}>
                {item.label}
              </a>
            );
          })}
        </nav>

        <div className="site-actions">
          <a
            href="/registry/index.json"
            target="_blank"
            rel="noreferrer"
            title="Machine-readable registry JSON"
            className="site-chip"
          >
            index.json
          </a>
          <a href="https://github.com/stliu/a2acards" target="_blank" rel="noreferrer" className="site-chip">
            github
          </a>
        </div>
      </div>
    </header>
  );
}
