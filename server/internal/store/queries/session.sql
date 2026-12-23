-- name: InsertRefreshFamily :exec
INSERT INTO refresh_family (id, account_id, client_id, amr, scope, scope_mode, created_at, expires_at, revoked_at)
VALUES (sqlc.arg('id'), sqlc.arg('account_id'), sqlc.arg('client_id'), sqlc.arg('amr'), sqlc.arg('scope'), sqlc.arg('scope_mode'), sqlc.arg('created_at'), sqlc.arg('expires_at'), sqlc.arg('revoked_at'));

-- name: GetRefreshFamily :one
SELECT * FROM refresh_family WHERE id = sqlc.arg('id');

-- name: RevokeRefreshFamily :exec
UPDATE refresh_family SET revoked_at = sqlc.arg('revoked_at') WHERE id = sqlc.arg('id') AND revoked_at IS NULL;

-- name: RevokeAccountRefreshFamilies :exec
UPDATE refresh_family SET revoked_at = sqlc.arg('revoked_at') WHERE account_id = sqlc.arg('account_id') AND revoked_at IS NULL;

-- name: UpdateRefreshFamilyExpires :exec
UPDATE refresh_family SET expires_at = sqlc.arg('expires_at') WHERE id = sqlc.arg('id');

-- name: InsertSessionRefreshToken :exec
INSERT INTO session_refresh_token (id, family_id, token_hash, created_at, expires_at, used_at, replaced_by, grace_until)
VALUES (sqlc.arg('id'), sqlc.arg('family_id'), sqlc.arg('token_hash'), sqlc.arg('created_at'), sqlc.arg('expires_at'), sqlc.arg('used_at'), sqlc.arg('replaced_by'), sqlc.arg('grace_until'));

-- name: GetSessionRefreshTokenByHash :one
SELECT * FROM session_refresh_token WHERE token_hash = sqlc.arg('token_hash');

-- name: GetSessionRefreshTokenByID :one
SELECT * FROM session_refresh_token WHERE id = sqlc.arg('id');

-- name: SpendSessionRefreshToken :execrows
UPDATE session_refresh_token
SET used_at = sqlc.arg('used_at'), replaced_by = sqlc.arg('replaced_by'),
    grace_until = sqlc.arg('grace_until')
WHERE id = sqlc.arg('id') AND used_at IS NULL;

-- name: ReplaceSessionRefreshSuccessor :execrows
UPDATE session_refresh_token
SET replaced_by = sqlc.arg('new_successor')
WHERE id = sqlc.arg('id') AND used_at IS NOT NULL AND replaced_by = sqlc.arg('expected_successor');

-- name: DeleteUnusedSessionRefreshToken :execrows
DELETE FROM session_refresh_token
WHERE id = sqlc.arg('id') AND used_at IS NULL;

-- name: EnsureAccount :exec
INSERT INTO account (id, created_at, last_activity_at)
VALUES (sqlc.arg('id'), sqlc.arg('created_at'), sqlc.arg('last_activity_at'))
ON CONFLICT(id) DO NOTHING;

-- name: DeleteUsedSessionRefreshTokens :execrows
DELETE FROM session_refresh_token
WHERE family_id = sqlc.arg('family_id')
  AND used_at IS NOT NULL
  AND used_at < sqlc.arg('cutoff_ms');
