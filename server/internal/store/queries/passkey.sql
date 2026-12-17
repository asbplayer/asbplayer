-- name: InsertWebauthnCeremony :exec
INSERT INTO webauthn_ceremony (id, kind, auth_request_id, user_id, payload, expires_at, created_at)
VALUES (sqlc.arg('id'), sqlc.arg('kind'), sqlc.arg('auth_request_id'), sqlc.arg('user_id'), sqlc.arg('payload'), sqlc.arg('expires_at'), sqlc.arg('created_at'));

-- name: GetWebauthnCeremony :one
SELECT * FROM webauthn_ceremony WHERE id = sqlc.arg('id');

-- name: ConsumeWebauthnCeremony :one
DELETE FROM webauthn_ceremony WHERE id = sqlc.arg('id')
RETURNING payload, user_id, auth_request_id, expires_at;

-- name: DeleteWebauthnCeremony :exec
DELETE FROM webauthn_ceremony WHERE id = sqlc.arg('id');

-- name: InsertAuthMethod :exec
INSERT INTO auth_method (id, account_id, kind, passkey_credential_id, passkey_public_key, passkey_alg, passkey_sign_count, passkey_backup_eligible, passkey_backup_state, passkey_transports, identity_issuer, identity_sub, created_at, last_used_at)
VALUES (sqlc.arg('id'), sqlc.arg('account_id'), sqlc.arg('kind'), sqlc.arg('credential_id'), sqlc.arg('public_key'), sqlc.arg('alg'), sqlc.arg('sign_count'), sqlc.arg('backup_eligible'), sqlc.arg('backup_state'), sqlc.arg('transports'), sqlc.arg('issuer'), sqlc.arg('sub'), sqlc.arg('created_at'), sqlc.arg('last_used_at'));

-- name: InsertPasskeyIfAbsent :execrows
INSERT INTO auth_method (id, account_id, kind, passkey_credential_id, passkey_public_key, passkey_alg, passkey_sign_count, passkey_backup_eligible, passkey_backup_state, passkey_transports, identity_issuer, identity_sub, created_at, last_used_at)
VALUES (sqlc.arg('id'), sqlc.arg('account_id'), 'passkey', sqlc.arg('credential_id'), sqlc.arg('public_key'), sqlc.arg('alg'), sqlc.arg('sign_count'), sqlc.arg('backup_eligible'), sqlc.arg('backup_state'), sqlc.arg('transports'), NULL, NULL, sqlc.arg('created_at'), sqlc.arg('last_used_at'))
ON CONFLICT (passkey_credential_id) DO NOTHING;

-- name: GetAuthMethodByCredentialID :one
SELECT * FROM auth_method WHERE passkey_credential_id = sqlc.arg('credential_id');

-- name: GetAuthMethodByIDForAccount :one
SELECT * FROM auth_method WHERE id = sqlc.arg('id') AND account_id = sqlc.arg('account_id');

-- name: ListAuthMethodsByAccount :many
SELECT * FROM auth_method WHERE account_id = sqlc.arg('account_id') ORDER BY created_at;

-- name: DeleteAuthMethodIfNotLast :execrows
DELETE FROM auth_method
WHERE auth_method.id = sqlc.arg('id') AND auth_method.account_id = sqlc.arg('account_id')
  AND (SELECT COUNT(*) FROM auth_method AS other WHERE other.account_id = sqlc.arg('account_id')) > 1;

-- name: UpdateAuthMethodLogin :execrows
UPDATE auth_method
SET passkey_sign_count = sqlc.arg('sign_count'), passkey_backup_eligible = sqlc.arg('backup_eligible'),
    passkey_backup_state = sqlc.arg('backup_state'), last_used_at = sqlc.arg('last_used_at')
WHERE passkey_credential_id = sqlc.arg('credential_id');

-- name: DeleteExpiredWebauthnCeremonies :exec
DELETE FROM webauthn_ceremony WHERE expires_at < sqlc.arg('now_ms');
