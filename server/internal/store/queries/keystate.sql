-- name: GetKeyState :one
SELECT kid FROM key_state WHERE id = 1;

-- name: InsertKeyStateIfAbsent :execrows
INSERT INTO key_state (id, kid) VALUES (1, sqlc.arg('kid')) ON CONFLICT (id) DO NOTHING;

-- name: UpdateKeyState :exec
UPDATE key_state SET kid = sqlc.arg('kid') WHERE id = 1;
