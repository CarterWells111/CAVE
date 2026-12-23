-- A null zone denotes an account still using the legacy UTC-only client.
CREATE TABLE IF NOT EXISTS cave_usage_zones (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  time_zone TEXT,
  starts_at INTEGER NOT NULL,
  paid_from INTEGER NOT NULL,
  resets_at INTEGER NOT NULL
);

-- A zero cost denotes a greeting. No message, response, session or report data.
CREATE TABLE IF NOT EXISTS cave_usage_events (
  account_id TEXT NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  request_digest TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  cost INTEGER NOT NULL CHECK (cost >= 0),
  PRIMARY KEY (account_id, request_digest)
);
CREATE INDEX IF NOT EXISTS cave_usage_by_time ON cave_usage_events(account_id, occurred_at);

-- Only unresolved requests need payload binding. A released lease retains the
-- fingerprint for same-body retries, never the conversation or generated text.
CREATE TABLE IF NOT EXISTS cave_usage_leases (
  account_id TEXT NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  request_digest TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  lease_id TEXT,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, request_digest)
);
CREATE INDEX IF NOT EXISTS cave_leases_by_expiry ON cave_usage_leases(account_id, expires_at);
CREATE TRIGGER IF NOT EXISTS cave_leases_prune AFTER INSERT ON cave_usage_leases
BEGIN
  DELETE FROM cave_usage_leases WHERE account_id = NEW.account_id
    AND expires_at < NEW.expires_at - 604800000;
END;

-- Legacy counters have no per-request timestamps. Attribute the aggregate to
-- the last recorded UTC hour, retaining the current UTC day's spend at upgrade.
INSERT OR IGNORE INTO cave_usage_events (account_id, request_digest, occurred_at, cost)
SELECT account_id, 'legacy', hour_start, day_used FROM assistant_usage WHERE day_used > 0;

-- Retain retry keys for a week, including retries spanning local midnight.
CREATE TRIGGER IF NOT EXISTS cave_usage_prune AFTER INSERT ON cave_usage_events
BEGIN
  DELETE FROM cave_usage_leases WHERE account_id = NEW.account_id
    AND request_digest = NEW.request_digest;
  DELETE FROM cave_usage_events WHERE account_id = NEW.account_id
    AND occurred_at < NEW.occurred_at - 604800000;
END;
