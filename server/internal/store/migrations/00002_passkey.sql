-- +goose Up
CREATE TABLE IF NOT EXISTS webauthn_ceremony (
    id              TEXT PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('passkey', 'passkey_link')),
    auth_request_id TEXT NOT NULL DEFAULT '',
    user_id         TEXT NOT NULL DEFAULT '',
    payload         TEXT NOT NULL,
    expires_at      BIGINT NOT NULL,
    created_at      BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webauthn_ceremony_expires ON webauthn_ceremony(expires_at);

-- +goose Down
DROP TABLE IF EXISTS webauthn_ceremony;
