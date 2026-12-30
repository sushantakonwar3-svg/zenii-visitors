-- D1 schema for the private visitor log. The Worker applies this schema
-- automatically on first use, so a fresh database works without a manual step.
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  page TEXT NOT NULL,
  label TEXT,
  visitor_id TEXT NOT NULL,
  referrer TEXT,
  device TEXT,
  browser TEXT,
  os TEXT,
  city TEXT,
  region TEXT,
  country TEXT,
  timezone TEXT,
  language TEXT
);

CREATE INDEX IF NOT EXISTS idx_visits_created_at ON visits(created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
