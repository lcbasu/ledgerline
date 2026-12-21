-- Sarvam extract results, keyed by file hash + language: the same invoice is never paid for twice.
CREATE TABLE IF NOT EXISTS extractions (
  sha256 TEXT NOT NULL,
  language TEXT NOT NULL,
  response TEXT NOT NULL,
  pages INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (sha256, language)
);

-- One row per invoice check, scoped to a browser workspace.
CREATE TABLE IF NOT EXISTS checks (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  sample TEXT,
  supplier TEXT,
  supplier_gstin TEXT,
  invoice_number TEXT,
  total_paise INTEGER NOT NULL DEFAULT 0,
  pay_now_paise INTEGER NOT NULL DEFAULT 0,
  hold_paise INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL,
  decision TEXT,
  cost_micros INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0,
  basis TEXT NOT NULL,
  steps TEXT NOT NULL,
  result TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS checks_workspace ON checks (workspace, created_at);

-- Append-only audit log: who did what, when, to which invoice.
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  check_id TEXT NOT NULL,
  workspace TEXT NOT NULL,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS audit_check ON audit (check_id, id);

-- Live Sarvam pages used per day, overall ('*') and per hashed visitor: protects the credit.
CREATE TABLE IF NOT EXISTS usage (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  pages INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, visitor)
);
