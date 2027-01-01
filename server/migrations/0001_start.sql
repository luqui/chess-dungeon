CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL
);
-- Sign-ins that are under way.
CREATE TABLE signins (state TEXT PRIMARY KEY, nonce TEXT NOT NULL, invite TEXT, wants_to_buy INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE invites (code TEXT PRIMARY KEY, note TEXT NOT NULL, created INTEGER NOT NULL);
-- What gave an account the full game, such as 'stripe:pi_1' or 'invite:ABC'. Each source does so for one account.
CREATE TABLE unlocks (
  source TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, created INTEGER NOT NULL
);
CREATE INDEX unlocks_of ON unlocks(account);
-- Sales that were taken back, and never count again.
CREATE TABLE revoked (source TEXT PRIMARY KEY);
-- `saved` is opaque here. Each change gives a new `revision`, which the client picks.
CREATE TABLE dungeons (
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, name TEXT NOT NULL,
  revision TEXT NOT NULL, updated INTEGER NOT NULL, saved BLOB NOT NULL, PRIMARY KEY (account, id)
);
