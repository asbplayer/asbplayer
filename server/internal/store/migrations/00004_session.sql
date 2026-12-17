-- +goose Up
-- Minimal single-client session layer.
CREATE TABLE IF NOT EXISTS login_flow (
    id             TEXT PRIMARY KEY,
    client_id      TEXT NOT NULL,
    redirect_uri   TEXT NOT NULL,
    state          TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    mode           TEXT NOT NULL DEFAULT 'login' CHECK (mode IN ('login', 'link')),
    user_id        TEXT NOT NULL DEFAULT '',
    amr            TEXT NOT NULL DEFAULT '',
    scopes         TEXT NOT NULL DEFAULT '',
    scope_mode     TEXT NOT NULL DEFAULT 'default' CHECK (scope_mode IN ('default', 'explicit')),
    code_hash      TEXT UNIQUE,
    expires_at     BIGINT NOT NULL,
    consumed_at    BIGINT,
    created_at     BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS refresh_family (
    id          TEXT PRIMARY KEY,
    account_id  TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    client_id   TEXT NOT NULL,
    amr         TEXT NOT NULL,
    scope       TEXT NOT NULL,
    scope_mode  TEXT NOT NULL CHECK (scope_mode IN ('default', 'explicit')),
    created_at  BIGINT NOT NULL,
    expires_at  BIGINT NOT NULL,
    revoked_at  BIGINT
);
CREATE INDEX IF NOT EXISTS idx_refresh_family_account ON refresh_family(account_id);

CREATE TABLE IF NOT EXISTS session_refresh_token (
    id           TEXT PRIMARY KEY,
    family_id    TEXT NOT NULL REFERENCES refresh_family(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   BIGINT NOT NULL,
    expires_at   BIGINT NOT NULL,
    used_at      BIGINT,
    replaced_by  TEXT REFERENCES session_refresh_token(id),
    grace_until  BIGINT
);
CREATE INDEX IF NOT EXISTS idx_session_token_family ON session_refresh_token(family_id);
CREATE INDEX IF NOT EXISTS idx_session_token_replaced_by ON session_refresh_token(replaced_by);

-- +goose Down
DROP TABLE IF EXISTS session_refresh_token;
DROP TABLE IF EXISTS refresh_family;
DROP TABLE IF EXISTS login_flow;
