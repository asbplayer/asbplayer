-- name: GetAuthMethodByIssuerSub :one
SELECT * FROM auth_method WHERE identity_issuer = sqlc.arg('issuer') AND identity_sub = sqlc.arg('sub');

-- name: InsertOIDCMethodIfAbsent :execrows
INSERT INTO auth_method (id, account_id, kind, passkey_credential_id, passkey_public_key, passkey_alg, passkey_sign_count, passkey_backup_eligible, passkey_backup_state, passkey_transports, identity_issuer, identity_sub, created_at, last_used_at)
VALUES (sqlc.arg('id'), sqlc.arg('account_id'), sqlc.arg('kind'), NULL, NULL, NULL, NULL, NULL, NULL, NULL, sqlc.arg('issuer'), sqlc.arg('sub'), sqlc.arg('created_at'), sqlc.arg('last_used_at'))
ON CONFLICT (identity_issuer, identity_sub) DO NOTHING;

-- name: UpdateAuthMethodLastUsed :exec
UPDATE auth_method SET last_used_at = sqlc.arg('last_used_at') WHERE id = sqlc.arg('id');
