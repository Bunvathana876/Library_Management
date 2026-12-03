CREATE TABLE login_limits (
    bucket integer PRIMARY KEY CHECK (bucket BETWEEN 0 AND 131071),
    hits integer NOT NULL CHECK (hits >= 0),
    until_at timestamptz NOT NULL
);
