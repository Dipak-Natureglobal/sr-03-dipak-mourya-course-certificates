-- F-06 admin sign-in. Passwords are stored as scrypt hashes; session tokens only as SHA-256 hashes.
CREATE TABLE admins (
  admin_id      bigserial PRIMARY KEY,
  email         text NOT NULL CHECK (email = lower(email) AND btrim(email) <> ''),
  password_hash text NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admins_email_key ON admins (email);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  admin_id   bigint NOT NULL REFERENCES admins(admin_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions (expires_at);
