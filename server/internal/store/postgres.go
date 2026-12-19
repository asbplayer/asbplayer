package store

import (
	"context"
	"database/sql"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
)

// OpenPostgres opens a Postgres-backed store. The DSN is a Postgres connection
// string, e.g. postgres://user:pass@host:5432/db?sslmode=require.
func OpenPostgres(dsn string) (*SQLStore, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	s := &SQLStore{db: db, dialect: postgresDialect{db: db}}
	if err := migratePostgres(db); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// migratePostgres serializes migrations across concurrent replicas. A plain
// provider.Up is not safe on a fresh database: goose's HasPending (called
// first by Up) creates the version table without holding its lock, so
// concurrent boots race on catalog creation. Hold our own advisory lock around
// the whole Up call and also configure goose's session locker. Lock order is
// always outer-then-goose, so no deadlock.
func migratePostgres(db *sql.DB) error {
	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return err
	}
	ctx := context.Background()
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err := conn.ExecContext(ctx, `SELECT pg_advisory_lock(727271)`); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, `SELECT pg_advisory_unlock(727271)`)
	return applyMigrations(db, goose.DialectPostgres, []goose.ProviderOption{goose.WithSessionLocker(locker)})
}
