-- +goose Up
-- Short-lived login and account-linking attempts.
CREATE TABLE IF NOT EXISTS login_attempt (
    id                            TEXT PRIMARY KEY,
    method                        TEXT NOT NULL CHECK (method IN ('oidc', 'oauth2', 'passkey')),
    redirect_uri                  TEXT NOT NULL,
    app_state                     TEXT NOT NULL,
    code_challenge                TEXT NOT NULL,
    scopes                        TEXT NOT NULL DEFAULT '',
    scope_mode                    TEXT NOT NULL DEFAULT 'default' CHECK (scope_mode IN ('default', 'explicit')),
    expires_at                    BIGINT NOT NULL,
    created_at                    BIGINT NOT NULL,
    auth_consumed_at              BIGINT,
    account_id                    TEXT,
    amr                           TEXT NOT NULL DEFAULT '',
    code_hash                     TEXT,
    code_expires_at               BIGINT,
    code_consumed_at              BIGINT,
    oidc_provider                 TEXT,
    oidc_state                    TEXT,
    oidc_nonce                    TEXT,
    oidc_code_verifier            TEXT,
    oidc_callback_uri             TEXT,
    webauthn_operation            TEXT,
    webauthn_proposed_account_id  TEXT,
    webauthn_ceremony_payload     TEXT,
    CHECK (
        (method IN ('oidc', 'oauth2')
            AND oidc_provider IS NOT NULL
            AND oidc_state IS NOT NULL
            AND oidc_nonce IS NOT NULL
            AND oidc_code_verifier IS NOT NULL
            AND oidc_callback_uri IS NOT NULL
            AND webauthn_operation IS NULL
            AND webauthn_proposed_account_id IS NULL
            AND webauthn_ceremony_payload IS NULL)
        OR
        (method = 'passkey'
            AND oidc_provider IS NULL
            AND oidc_state IS NULL
            AND oidc_nonce IS NULL
            AND oidc_code_verifier IS NULL
            AND oidc_callback_uri IS NULL
            AND webauthn_operation IN ('login', 'register')
            AND webauthn_ceremony_payload IS NOT NULL
            AND (
                (webauthn_operation = 'login' AND webauthn_proposed_account_id IS NULL)
                OR (webauthn_operation = 'register' AND webauthn_proposed_account_id IS NOT NULL)
            ))
    ),
    CHECK (
        (code_hash IS NULL AND code_expires_at IS NULL AND code_consumed_at IS NULL)
        OR (code_hash IS NOT NULL AND code_expires_at IS NOT NULL)
    ),
    CHECK (code_hash IS NULL OR account_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_login_attempt_oidc_state
    ON login_attempt(oidc_state) WHERE oidc_state IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_login_attempt_code_hash
    ON login_attempt(code_hash) WHERE code_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_login_attempt_expires ON login_attempt(expires_at);

CREATE TABLE IF NOT EXISTS link_attempt (
    id                            TEXT PRIMARY KEY,
    method                        TEXT NOT NULL CHECK (method IN ('oidc', 'oauth2', 'passkey')),
    account_id                    TEXT NOT NULL,
    expires_at                    BIGINT NOT NULL,
    created_at                    BIGINT NOT NULL,
    auth_consumed_at              BIGINT,
    completed_at                  BIGINT,
    oidc_provider                 TEXT,
    oidc_state                    TEXT,
    oidc_nonce                    TEXT,
    oidc_code_verifier            TEXT,
    oidc_callback_uri             TEXT,
    oidc_redirect_uri             TEXT,
    oidc_verified_at              BIGINT,
    oidc_kind                     TEXT,
    oidc_issuer                   TEXT,
    oidc_sub                      TEXT,
    webauthn_ceremony_payload     TEXT,
    CHECK (
        (method IN ('oidc', 'oauth2')
            AND oidc_provider IS NOT NULL
            AND oidc_state IS NOT NULL
            AND oidc_nonce IS NOT NULL
            AND oidc_code_verifier IS NOT NULL
            AND oidc_callback_uri IS NOT NULL
            AND oidc_redirect_uri IS NOT NULL
            AND webauthn_ceremony_payload IS NULL)
        OR
        (method = 'passkey'
            AND oidc_provider IS NULL
            AND oidc_state IS NULL
            AND oidc_nonce IS NULL
            AND oidc_code_verifier IS NULL
            AND oidc_callback_uri IS NULL
            AND oidc_redirect_uri IS NULL
            AND webauthn_ceremony_payload IS NOT NULL)
    ),
    CHECK (
        (oidc_verified_at IS NULL AND oidc_kind IS NULL AND oidc_issuer IS NULL AND oidc_sub IS NULL)
        OR (oidc_verified_at IS NOT NULL AND oidc_kind IS NOT NULL AND oidc_issuer IS NOT NULL AND oidc_sub IS NOT NULL)
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_link_attempt_oidc_state
    ON link_attempt(oidc_state) WHERE oidc_state IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_link_attempt_expires ON link_attempt(expires_at);

-- +goose Down
DROP TABLE IF EXISTS link_attempt;
DROP TABLE IF EXISTS login_attempt;
