-- Keep one current record per memory. Deletes replace the sealed card with a
-- content-free sealed tombstone. Never prune it while the account exists.
CREATE TABLE IF NOT EXISTS memory_cards (
  account_id TEXT NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (id = lower(id)),
  version INTEGER NOT NULL CHECK (version > 0),
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  sealed TEXT NOT NULL,
  PRIMARY KEY (account_id, id),
  UNIQUE (account_id, sequence)
);

-- No request/response bodies. The keyed digest binds the request to its
-- payload. The compact receipt stores only acknowledged version numbers.
CREATE TABLE IF NOT EXISTS memory_sync_receipts (
  account_id TEXT NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  nonce TEXT NOT NULL,
  versions TEXT NOT NULL,
  PRIMARY KEY (account_id, request_id)
);
