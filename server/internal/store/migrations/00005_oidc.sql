-- +goose Up
-- Short-lived OIDC RP state bound to a login flow or an authenticated link.
CREATE TABLE IF NOT EXISTS oidc_flow (
    id              TEXT PRIMARY KEY,
    state           TEXT NOT NULL UNIQUE,
    provider        TEXT NOT NULL,
    nonce           TEXT NOT NULL,
    code_verifier   TEXT NOT NULL,
    redirect_uri    TEXT NOT NULL,
    mode            TEXT NOT NULL CHECK (mode IN ('login', 'link')),
    auth_request_id TEXT NOT NULL DEFAULT '',
    account_id      TEXT NOT NULL DEFAULT '',
    consumed_at     BIGINT,
    verified_at     BIGINT,
    completed_at    BIGINT,
    kind            TEXT NOT NULL DEFAULT '',
    issuer          TEXT NOT NULL DEFAULT '',
    sub             TEXT NOT NULL DEFAULT '',
    expires_at      BIGINT NOT NULL,
    created_at      BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oidc_flow_expires ON oidc_flow(expires_at);

-- +goose Down
DROP TABLE IF EXISTS oidc_flow;
