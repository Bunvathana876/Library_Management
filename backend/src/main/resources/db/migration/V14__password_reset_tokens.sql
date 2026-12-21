CREATE TABLE password_reset_tokens (
    email varchar(254) PRIMARY KEY,
    token_hash char(64) NOT NULL UNIQUE,
    sent_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);

CREATE INDEX idx_password_reset_tokens_expires_at
    ON password_reset_tokens (expires_at);

CREATE TABLE password_reset_limits (
    bucket integer PRIMARY KEY CHECK (bucket BETWEEN 0 AND 196607),
    hits integer NOT NULL CHECK (hits >= 0),
    until_at timestamptz NOT NULL
);
