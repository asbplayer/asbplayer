package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"

	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

// SQLStore is the Store implementation for SQL databases. The database-specific
// query layer is selected once in OpenPostgres or a future adapter's Open
// constructor. Shared methods own transactions and lifecycle only.
type SQLStore struct {
	db      *sql.DB
	dialect sqlDialect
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
