package store

// Queries are authored once in queries/ (sqlc.arg named parameters are
// engine-agnostic) and shared by both sqlc engines via sqlc.yaml. A query
// that genuinely diverges per dialect is the signal to split a per-engine
// query directory again. Until then, keep exactly one copy of each query.
//
// The dialect adapters in dialect_sqlite.go and dialect_postgres.go are
// rendered from dialect.go.tmpl by dialectgen. Put behavior that genuinely
// cannot be shared in a hand-written dialect_<name>_extra.go file.
//
//go:generate go tool sqlc -f ../../sqlc.yaml generate
//go:generate go run ./dialectgen
