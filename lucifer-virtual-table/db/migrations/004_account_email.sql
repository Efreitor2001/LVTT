ALTER TABLE accounts ADD COLUMN email_verified_at BIGINT;

CREATE TABLE account_email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify-email', 'reset-password')),
  expires_at BIGINT NOT NULL
);

CREATE INDEX account_email_tokens_account ON account_email_tokens(user_id, purpose);
CREATE INDEX account_email_tokens_expiry ON account_email_tokens(expires_at);
CREATE INDEX auth_attempts_expiry ON auth_attempts(created_at);
