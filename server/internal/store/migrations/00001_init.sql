-- +goose Up
-- asbplayer auth server schema.
-- IDs are app-generated UUIDv7; timestamps are unix milliseconds.

CREATE TABLE IF NOT EXISTS account (
    id               TEXT PRIMARY KEY,
    created_at       BIGINT NOT NULL,
    last_activity_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_account_last_activity ON account(last_activity_at);

CREATE TABLE IF NOT EXISTS auth_method (
    id                      TEXT PRIMARY KEY,
    account_id              TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
    kind                    TEXT NOT NULL CHECK (kind IN ('passkey', 'oidc', 'oauth2')),
    passkey_credential_id   TEXT UNIQUE,
    passkey_public_key      TEXT,
    passkey_alg             TEXT,
    passkey_sign_count      BIGINT,
    passkey_backup_eligible BIGINT,
    passkey_backup_state    BIGINT,
    passkey_transports      TEXT,
    identity_issuer         TEXT,
    identity_sub            TEXT,
    created_at              BIGINT NOT NULL,
    last_used_at            BIGINT,
    UNIQUE (identity_issuer, identity_sub),
    CHECK (
        (kind = 'passkey'
            AND passkey_credential_id IS NOT NULL
            AND passkey_public_key IS NOT NULL
            AND identity_issuer IS NULL
            AND identity_sub IS NULL)
        OR (kind IN ('oidc', 'oauth2')
            AND identity_issuer IS NOT NULL
            AND identity_sub IS NOT NULL
            AND passkey_credential_id IS NULL
            AND passkey_public_key IS NULL
            AND passkey_alg IS NULL
            AND passkey_sign_count IS NULL
            AND passkey_backup_eligible IS NULL
            AND passkey_backup_state IS NULL
            AND passkey_transports IS NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_auth_method_account ON auth_method(account_id);

-- +goose Down
DROP TABLE IF EXISTS auth_method;
DROP TABLE IF EXISTS account;
