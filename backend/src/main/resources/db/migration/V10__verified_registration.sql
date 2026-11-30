CREATE TABLE registration_tokens (
    email varchar(254) PRIMARY KEY,
    token_hash char(64) NOT NULL UNIQUE,
    sent_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE TABLE membership_claims (
    id uuid PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    email varchar(254) NOT NULL,
    applicant_name varchar(120) NOT NULL,
    password_hash varchar(100) NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    UNIQUE(member_id), UNIQUE(email)
);
CREATE TABLE registration_activations (
    account_id bigint PRIMARY KEY REFERENCES app_users(id),
    member_id bigint NOT NULL,
    verified_at timestamptz NOT NULL,
    activated_at timestamptz NOT NULL DEFAULT now(),
    approved_by bigint REFERENCES app_users(id),
    action varchar(20) NOT NULL,
    CHECK ((action = 'NEW_MEMBER' AND approved_by IS NULL) OR
           (action = 'APPROVED_CLAIM' AND approved_by IS NOT NULL AND approved_by <> account_id))
);
CREATE TABLE registration_limits (
    bucket text PRIMARY KEY,
    hits integer NOT NULL,
    until_at timestamptz NOT NULL
);
