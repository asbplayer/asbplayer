-- name: InsertAccount :exec
INSERT INTO account (id, created_at, last_activity_at)
VALUES (sqlc.arg('id'), sqlc.arg('created_at'), sqlc.arg('last_activity_at'));

-- name: TouchAccount :execrows
UPDATE account SET last_activity_at = sqlc.arg('last_activity_at') WHERE id = sqlc.arg('id');
