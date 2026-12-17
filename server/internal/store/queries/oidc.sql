-- name: InsertOIDCFlow :exec
INSERT INTO oidc_flow (id, state, provider, nonce, code_verifier, redirect_uri, mode, auth_request_id, account_id, expires_at, created_at)
VALUES (sqlc.arg('id'), sqlc.arg('state'), sqlc.arg('provider'), sqlc.arg('nonce'), sqlc.arg('code_verifier'), sqlc.arg('redirect_uri'), sqlc.arg('mode'), sqlc.arg('auth_request_id'), sqlc.arg('account_id'), sqlc.arg('expires_at'), sqlc.arg('created_at'));

-- name: GetOIDCFlowByState :one
SELECT * FROM oidc_flow WHERE state = sqlc.arg('state');

-- name: DeleteOIDCFlow :exec
DELETE FROM oidc_flow WHERE id = sqlc.arg('id');

-- name: ConsumeOIDCFlowByState :one
UPDATE oidc_flow SET consumed_at = sqlc.arg('now_ms')
WHERE state = sqlc.arg('state') AND consumed_at IS NULL AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: VerifyOIDCFlow :one
UPDATE oidc_flow
SET verified_at = sqlc.arg('verified_at'), kind = sqlc.arg('kind'), issuer = sqlc.arg('issuer'),
    sub = sqlc.arg('sub'), expires_at = sqlc.arg('expires_at')
WHERE id = sqlc.arg('id') AND mode = 'link' AND consumed_at IS NOT NULL
  AND verified_at IS NULL AND expires_at > sqlc.arg('verified_at')
RETURNING *;

-- name: CompleteOIDCLink :one
UPDATE oidc_flow SET completed_at = sqlc.arg('now_ms')
WHERE id = sqlc.arg('id') AND mode = 'link' AND account_id = sqlc.arg('account_id')
  AND consumed_at IS NOT NULL AND verified_at IS NOT NULL AND completed_at IS NULL
  AND expires_at > sqlc.arg('now_ms')
RETURNING *;

-- name: DeleteExpiredOIDCFlows :exec
DELETE FROM oidc_flow WHERE expires_at < sqlc.arg('now_ms');

-- name: GetAuthMethodByIssuerSub :one
SELECT * FROM auth_method WHERE identity_issuer = sqlc.arg('issuer') AND identity_sub = sqlc.arg('sub');

-- name: InsertOIDCMethodIfAbsent :execrows
INSERT INTO auth_method (id, account_id, kind, passkey_credential_id, passkey_public_key, passkey_alg, passkey_sign_count, passkey_backup_eligible, passkey_backup_state, passkey_transports, identity_issuer, identity_sub, created_at, last_used_at)
VALUES (sqlc.arg('id'), sqlc.arg('account_id'), sqlc.arg('kind'), NULL, NULL, NULL, NULL, NULL, NULL, NULL, sqlc.arg('issuer'), sqlc.arg('sub'), sqlc.arg('created_at'), sqlc.arg('last_used_at'))
ON CONFLICT (identity_issuer, identity_sub) DO NOTHING;

-- name: UpdateAuthMethodLastUsed :exec
UPDATE auth_method SET last_used_at = sqlc.arg('last_used_at') WHERE id = sqlc.arg('id');
