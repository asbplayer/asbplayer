# Server instructions

This directory is a standalone Go backend for the asbplayer app and extension.

## Tests

Test observable data/state effects. Prefer focused tests with high coverage over mocks that duplicate implementation logic.

## Prose

Prefer self-documenting code with no comments over code with unnecessary comments. Prefer human-readable, straightforward English. No em-dashes or semicolons.

## Store

The store dialect adapters live in `internal/store/dialect.go.tmpl`. Both
`dialect_sqlite.go` and `dialect_postgres.go` are generated from it by
`go generate ./...`. Do not edit them directly. Keep schema column types mapped
consistently across sqlc engines (use `TEXT`/`BIGINT` for values represented as
strings/int64s) so the shared template stays dialect-neutral. Put behavior that
cannot be shared in `internal/store/dialect_sqlite_extra.go` or
`internal/store/dialect_postgres_extra.go`.
