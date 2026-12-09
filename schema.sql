CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  quote_number TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draft',
  customer TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  job_date TEXT,
  hire_type TEXT NOT NULL,
  description TEXT,
  location TEXT,
  hours REAL,
  days INTEGER,
  items_json TEXT NOT NULL,
  subtotal REAL NOT NULL,
  total REAL NOT NULL,
  notes TEXT,
  terms TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  accepted_at TEXT,
  accepted_by TEXT,
  declined_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_quotes_created ON quotes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_token ON quotes(token);

CREATE TABLE IF NOT EXISTS kml_ledger (
  id INTEGER PRIMARY KEY CHECK(id=1),
  payload TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
 number INTEGER PRIMARY KEY AUTOINCREMENT,
 job_id TEXT NOT NULL UNIQUE,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL,
 sent_at TEXT
);

CREATE TABLE IF NOT EXISTS handover_drafts (
 job_id TEXT PRIMARY KEY,
 payload TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS signed_handovers (
 job_id TEXT PRIMARY KEY,
 payload TEXT NOT NULL,
 signed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hire_returns (
 job_id TEXT PRIMARY KEY,
 payload TEXT NOT NULL,
 returned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS receipts (
 invoice_number INTEGER PRIMARY KEY,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL,
 sent_at TEXT
);

CREATE TABLE IF NOT EXISTS kml_cleanup_archives (
 id TEXT PRIMARY KEY,
 archived_at TEXT NOT NULL,
 restored_at TEXT,
 backup TEXT NOT NULL,
 invoice_numbers TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '',
 email TEXT NOT NULL DEFAULT '',
 address TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quote_customer_details (
 quote_id TEXT PRIMARY KEY REFERENCES quotes(id),
 customer_id TEXT REFERENCES customers(id),
 address TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_quote_customer_details_customer ON quote_customer_details(customer_id);

CREATE TABLE IF NOT EXISTS kml_business_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 payload TEXT NOT NULL,
 revision INTEGER NOT NULL,
 updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kml_excess_reviews (
 job_id TEXT PRIMARY KEY REFERENCES hire_returns(job_id),
 decision TEXT NOT NULL CHECK(decision IN ('approved','waived')),
 reason TEXT NOT NULL,
 reviewer_subject TEXT NOT NULL,
 reviewer_email TEXT NOT NULL,
 reviewed_at TEXT NOT NULL,
 proposal TEXT NOT NULL,
 return_recorded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kml_correction_requests (
 document_kind TEXT NOT NULL CHECK(document_kind IN ('invoice','receipt')),
 invoice_number INTEGER NOT NULL REFERENCES invoices(number),
 reason TEXT NOT NULL,
 snapshot TEXT NOT NULL,
 requested_by_subject TEXT NOT NULL,
 requested_by_email TEXT NOT NULL,
 requested_at TEXT NOT NULL,
 PRIMARY KEY (document_kind, invoice_number)
);
