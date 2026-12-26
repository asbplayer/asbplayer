-- +goose Up
-- Records the active signing-key identity so an accidental key overwrite at
-- startup fails loudly instead of silently invalidating sessions.
CREATE TABLE IF NOT EXISTS key_state (
    id  BIGINT PRIMARY KEY CHECK (id = 1),
    kid TEXT NOT NULL
);

-- +goose Down
DROP TABLE IF EXISTS key_state;
