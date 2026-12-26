CREATE TABLE email_outbox (
    id bigserial PRIMARY KEY,
    payload bytea NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    sent_at timestamptz,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_outbox_pending ON email_outbox (next_attempt_at, id)
    WHERE sent_at IS NULL;
