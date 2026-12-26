CREATE TABLE refresh_sessions (
    token_hash char(64) PRIMARY KEY,
    account_id bigint NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_version varchar(36) NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_sessions_account ON refresh_sessions(account_id);
CREATE INDEX refresh_sessions_expiry ON refresh_sessions(expires_at);
