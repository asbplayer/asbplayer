package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

// SQLStore is the Store implementation shared by SQLite (single-instance
// self-host / dev) and Postgres (replicated deployment). The dialect-specific
// query layer is selected once in OpenSQLite/OpenPostgres. Shared methods own
// transactions and lifecycle only.
type SQLStore struct {
	db      *sql.DB
	dialect sqlDialect
}

func OpenSQLite(path string) (*SQLStore, error) {
	dsn := "file:" + path + "?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &SQLStore{db: db, dialect: sqliteDialect{db: db}}
	if err := migrateSQLite(db); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

// OpenPostgres opens a Postgres-backed store (replicated deployment). The DSN
// is a Postgres connection string, e.g. postgres://user:pass@host:5432/db?sslmode=require.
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

// applyMigrations applies pending goose migrations. Applied files are
// immutable: schema changes are new numbered migrations, never edits.
func applyMigrations(db *sql.DB, dialect goose.Dialect, opts []goose.ProviderOption) error {
	ctx := context.Background()
	sub, err := fs.Sub(migrationFS, "migrations")
	if err != nil {
		return err
	}
	provider, err := goose.NewProvider(dialect, db, sub, opts...)
	if err != nil {
		return err
	}
	if _, err := provider.Up(ctx); err != nil {
		return fmt.Errorf("migrate (migrations): %w", err)
	}
	return nil
}

func migrateSQLite(db *sql.DB) error {
	return applyMigrations(db, goose.DialectSQLite3, nil)
}

// migratePostgres serializes migrations across concurrent replicas. SQLite is
// serialized by the single pooled connection. For Postgres a plain
// provider.Up is NOT safe on a fresh database: goose's HasPending (called
// first by Up) creates the version table without holding its lock, so
// concurrent boots race on catalog creation. We therefore hold our own
// advisory lock around the whole Up call, and also configure goose's session
// locker. Lock order is always outer-then-goose, so no deadlock.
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

func strPtr(v sql.NullString) *string {
	if !v.Valid {
		return nil
	}
	s := v.String
	return &s
}

func intPtr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	i := v.Int64
	return &i
}

func nullStr(p *string) sql.NullString {
	if p == nil {
		return sql.NullString{}
	}
	return sql.NullString{String: *p, Valid: true}
}

func nullInt(p *int64) sql.NullInt64 {
	if p == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: *p, Valid: true}
}

func (s *SQLStore) Close() error { return s.db.Close() }

func (s *SQLStore) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

// EnsureKeyState records the active signing-key identity (kid) on first boot
// and verifies it on later boots. A mismatch fails unless allowChange is set
// (explicit rotation), so an accidental key overwrite cannot silently
// invalidate every session.
func (s *SQLStore) EnsureKeyState(ctx context.Context, kid string, allowChange bool) error {
	inserted, err := s.dialect.insertKeyStateIfAbsent(ctx, kid)
	if err != nil {
		return fmt.Errorf("ensure key state: insert: %w", err)
	}
	if inserted > 0 {
		return nil
	}
	storedKid, err := s.dialect.getKeyState(ctx)
	if err != nil {
		return fmt.Errorf("ensure key state: read: %w", err)
	}
	if storedKid == kid {
		return nil
	}
	if !allowChange {
		return fmt.Errorf("signing key changed (stored kid %s, current %s); set ALLOW_KEY_CHANGE=true only for an intentional rotation", storedKid, kid)
	}
	if err := s.dialect.updateKeyState(ctx, kid); err != nil {
		return fmt.Errorf("ensure key state: update: %w", err)
	}
	return nil
}
