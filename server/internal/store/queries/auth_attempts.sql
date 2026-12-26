-- name: InsertLoginAttempt :exec
INSERT INTO login_attempt (
    id, method, redirect_uri, app_state, code_challenge, scopes, scope_mode,
    expires_at, created_at, auth_consumed_at, account_id, amr, code_hash,
    code_expires_at, code_consumed_at, oidc_provider, oidc_state, oidc_nonce,
    oidc_code_verifier, oidc_callback_uri, webauthn_operation,
    webauthn_proposed_account_id, webauthn_ceremony_payload
)
VALUES (
    sqlc.arg('id'), sqlc.arg('method'), sqlc.arg('redirect_uri'), sqlc.arg('app_state'),
    sqlc.arg('code_challenge'), sqlc.arg('scopes'), sqlc.arg('scope_mode'),
    sqlc.arg('expires_at'), sqlc.arg('created_at'), sqlc.arg('auth_consumed_at'),
    sqlc.arg('account_id'), sqlc.arg('amr'), sqlc.arg('code_hash'),
    sqlc.arg('code_expires_at'), sqlc.arg('code_consumed_at'), sqlc.arg('oidc_provider'),
    sqlc.arg('oidc_state'), sqlc.arg('oidc_nonce'), sqlc.arg('oidc_code_verifier'),
    sqlc.arg('oidc_callback_uri'), sqlc.arg('webauthn_operation'),
    sqlc.arg('webauthn_proposed_account_id'), sqlc.arg('webauthn_ceremony_payload')
);

-- name: ConsumeOIDCLoginAttemptByState :one
UPDATE login_attempt SET auth_consumed_at = sqlc.arg('now_ms')
WHERE oidc_state = sqlc.arg('oidc_state') AND method IN ('oidc', 'oauth2')
  AND auth_consumed_at IS NULL AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: ConsumePasskeyLoginAttempt :one
UPDATE login_attempt SET auth_consumed_at = sqlc.arg('now_ms')
WHERE id = sqlc.arg('id') AND method = 'passkey'
  AND webauthn_operation = sqlc.arg('operation')
  AND auth_consumed_at IS NULL AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: GetLoginAttemptByCodeHash :one
SELECT * FROM login_attempt WHERE code_hash = sqlc.arg('code_hash');

-- name: ConsumeLoginAttemptCode :one
UPDATE login_attempt SET code_consumed_at = sqlc.arg('now_ms')
WHERE code_hash = sqlc.arg('code_hash') AND code_consumed_at IS NULL
  AND code_expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: CompleteLoginAttempt :one
UPDATE login_attempt
SET account_id = sqlc.arg('account_id'), amr = sqlc.arg('amr'),
    code_hash = sqlc.arg('code_hash'), code_expires_at = sqlc.arg('code_expires_at')
WHERE id = sqlc.arg('id') AND auth_consumed_at IS NOT NULL
  AND account_id IS NULL AND code_hash IS NULL
RETURNING *;

-- name: DeleteExpiredLoginAttempts :exec
DELETE FROM login_attempt
WHERE expires_at < sqlc.arg('now_ms')
  AND (code_expires_at IS NULL OR code_expires_at < sqlc.arg('now_ms'));

-- name: InsertLinkAttempt :exec
INSERT INTO link_attempt (
    id, method, account_id, expires_at, created_at, auth_consumed_at, completed_at,
    oidc_provider, oidc_state, oidc_nonce, oidc_code_verifier, oidc_callback_uri,
    oidc_redirect_uri, oidc_verified_at, oidc_kind, oidc_issuer, oidc_sub, webauthn_ceremony_payload
)
VALUES (
    sqlc.arg('id'), sqlc.arg('method'), sqlc.arg('account_id'), sqlc.arg('expires_at'),
    sqlc.arg('created_at'), sqlc.arg('auth_consumed_at'), sqlc.arg('completed_at'),
    sqlc.arg('oidc_provider'), sqlc.arg('oidc_state'), sqlc.arg('oidc_nonce'),
    sqlc.arg('oidc_code_verifier'), sqlc.arg('oidc_callback_uri'), sqlc.arg('oidc_redirect_uri'),
    sqlc.arg('oidc_verified_at'), sqlc.arg('oidc_kind'), sqlc.arg('oidc_issuer'),
    sqlc.arg('oidc_sub'), sqlc.arg('webauthn_ceremony_payload')
);

-- name: ConsumeOIDCLinkAttemptByState :one
UPDATE link_attempt SET auth_consumed_at = sqlc.arg('now_ms')
WHERE oidc_state = sqlc.arg('oidc_state') AND method IN ('oidc', 'oauth2')
  AND auth_consumed_at IS NULL AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: VerifyOIDCLinkAttempt :one
UPDATE link_attempt
SET oidc_verified_at = sqlc.arg('verified_at'), oidc_kind = sqlc.arg('kind'),
    oidc_issuer = sqlc.arg('issuer'), oidc_sub = sqlc.arg('sub'),
    expires_at = sqlc.arg('expires_at')
WHERE id = sqlc.arg('id') AND method IN ('oidc', 'oauth2')
  AND auth_consumed_at IS NOT NULL AND oidc_verified_at IS NULL
  AND expires_at > sqlc.arg('verified_at')
RETURNING *;

-- name: CompleteOIDCLinkAttempt :one
UPDATE link_attempt SET completed_at = sqlc.arg('now_ms')
WHERE id = sqlc.arg('id') AND method IN ('oidc', 'oauth2')
  AND account_id = sqlc.arg('account_id') AND auth_consumed_at IS NOT NULL
  AND oidc_verified_at IS NOT NULL AND completed_at IS NULL
  AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: ConsumePasskeyLinkAttempt :one
UPDATE link_attempt SET auth_consumed_at = sqlc.arg('now_ms')
WHERE id = sqlc.arg('id') AND method = 'passkey' AND account_id = sqlc.arg('account_id')
  AND auth_consumed_at IS NULL AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: CompletePasskeyLinkAttempt :one
UPDATE link_attempt SET completed_at = sqlc.arg('now_ms')
WHERE id = sqlc.arg('id') AND method = 'passkey' AND account_id = sqlc.arg('account_id')
  AND auth_consumed_at IS NOT NULL AND completed_at IS NULL
  AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: DeleteExpiredLinkAttempts :exec
DELETE FROM link_attempt WHERE expires_at < sqlc.arg('now_ms');
