CREATE TABLE IF NOT EXISTS settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  data JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  token_value TEXT NOT NULL,
  data JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'New Request',
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  internal_notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS requests_created_idx ON requests (created DESC);
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  data JSONB NOT NULL,
  accepted BOOLEAN NOT NULL DEFAULT false,
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quotes_request_created_idx ON quotes (request_id, created DESC);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  quote_id TEXT UNIQUE NOT NULL REFERENCES quotes(id),
  data JSONB NOT NULL,
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_request_created_idx ON invoices (request_id, created DESC);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  verified BOOLEAN NOT NULL DEFAULT false,
  details TEXT NOT NULL DEFAULT '',
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS holds (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  team TEXT NOT NULL,
  start BIGINT NOT NULL,
  "end" BIGINT NOT NULL,
  expires BIGINT NOT NULL,
  confirmed BOOLEAN NOT NULL DEFAULT false,
  workload INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS holds_team_interval_idx ON holds (team, start, "end");
CREATE TABLE IF NOT EXISTS audit (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  request_id TEXT NOT NULL DEFAULT '',
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  request_id TEXT NOT NULL DEFAULT '',
  event TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS paystack_transactions (
  reference TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  amount INTEGER NOT NULL,
  authorization_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS paystack_request_created_idx ON paystack_transactions (request_id, created DESC);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_started TIMESTAMPTZ NOT NULL
);
