-- Postgres schema for Kings Delights Farms
-- Run this once on your Postgres database (Neon, Supabase, etc.)

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Requested',
  created TEXT NOT NULL,
  internal_notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id),
  data TEXT NOT NULL,
  accepted INTEGER DEFAULT 0,
  created TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id),
  quote_id TEXT UNIQUE REFERENCES quotes(id),
  data TEXT NOT NULL,
  created TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  request_id TEXT REFERENCES requests(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  verified INTEGER DEFAULT 0,
  details TEXT,
  created TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holds (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  team TEXT NOT NULL,
  start_at BIGINT NOT NULL,
  end_at BIGINT NOT NULL,
  expires BIGINT NOT NULL,
  confirmed INTEGER DEFAULT 0,
  workload INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id SERIAL PRIMARY KEY,
  actor TEXT,
  action TEXT,
  request_id TEXT,
  created TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  request_id TEXT,
  event TEXT,
  status TEXT,
  detail TEXT,
  created TEXT
);

CREATE TABLE IF NOT EXISTS paystack_transactions (
  reference TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  amount INTEGER NOT NULL,
  authorization_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created TEXT NOT NULL,
  paid_at TEXT
);
