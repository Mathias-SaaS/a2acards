CREATE TABLE IF NOT EXISTS studio_service_inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference_code TEXT NOT NULL UNIQUE,
  service_id TEXT NOT NULL CHECK (service_id IN (
    'app-store-screenshots',
    'aso-audit',
    'landing-seo-geo',
    'ios-utility-app'
  )),
  package_tier TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  reply_email TEXT NOT NULL,
  target_market TEXT NOT NULL,
  target_deadline TEXT,
  app_or_product_url TEXT,
  assets_url TEXT,
  project_brief TEXT NOT NULL,
  details_json TEXT NOT NULL,
  country TEXT NOT NULL,
  source_path TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL,
  is_synthetic INTEGER NOT NULL CHECK (is_synthetic IN (0, 1)),
  owner_notified_at TEXT,
  notify_status TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_studio_service_inquiries_created
  ON studio_service_inquiries (created_at DESC);

CREATE VIEW IF NOT EXISTS studio_service_inquiries_real AS
SELECT id, reference_code, service_id, package_tier, contact_name, reply_email,
       target_market, target_deadline, app_or_product_url, assets_url,
       project_brief, details_json, country, owner_notified_at, notify_status, created_at
FROM studio_service_inquiries
WHERE is_synthetic = 0;
