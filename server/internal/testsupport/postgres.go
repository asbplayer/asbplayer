// Package testsupport resolves a Postgres DSN for gated integration tests
// via two paths, in priority order:
//
//  1. ASB_TEST_POSTGRES_DSN set -> use it as-is (CI service container or a
//     locally managed cluster. See README.
//  2. ASB_TEST_USE_TESTCONTAINERS=1 -> start one ephemeral Postgres container
//     per test binary via testcontainers-go and reuse it for the process.
//
// Neither set -> returns "" and callers skip their Postgres tests.
package testsupport

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/testcontainers/testcontainers-go"
	pgcontainer "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/asbplayer/asbplayer/server/internal/store"
)

var (
	once sync.Once
	dsn  string
	err  error
)

// PostgresDSN returns a Postgres DSN for tests, or "" to skip gating.
func PostgresDSN(t *testing.T) string {
	t.Helper()
	if v := os.Getenv("ASB_TEST_POSTGRES_DSN"); v != "" {
		return v
	}
	if os.Getenv("ASB_TEST_USE_TESTCONTAINERS") != "1" {
		return ""
	}
	once.Do(func() {
		ctx := context.Background()
		ctr, cerr := pgcontainer.Run(ctx, "postgres:17-alpine",
			pgcontainer.WithDatabase("authserver_test"),
			pgcontainer.WithUsername("postgres"),
			pgcontainer.WithPassword("test"),
			testcontainers.WithWaitStrategy(
				wait.ForLog("database system is ready to accept connections").
					WithOccurrence(2).
					WithStartupTimeout(120*time.Second),
			),
		)
		if cerr != nil {
			err = cerr
			return
		}
		// Container is reaped by testcontainers' Ryuk sidecar at process exit.
		dsn, err = ctr.ConnectionString(ctx, "sslmode=disable")
	})
	if err != nil {
		t.Fatalf("start postgres testcontainer: %v", err)
	}
	return dsn
}

// IsolatedPostgresDSN returns baseDSN narrowed to a fresh schema created
// for one test. The schema is never dropped. Test databases are ephemeral
// (CI service container or testcontainer), so abandoned schemas cost
// nothing there. Against a long-lived local database they accumulate at
// roughly one per store-backed test per run.
func IsolatedPostgresDSN(t *testing.T, baseDSN string) string {
	t.Helper()
	admin, err := sql.Open("pgx", baseDSN)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	ctx := context.Background()
	for range 3 {
		schema, err := randomSchemaName()
		if err != nil {
			t.Fatalf("generate test schema name: %v", err)
		}
		if _, err := admin.ExecContext(ctx, `CREATE SCHEMA `+schema); err != nil {
			continue
		}
		return withSearchPath(baseDSN, schema)
	}
	t.Fatal("create isolated test schema: repeated name collisions")
	return ""
}

func randomSchemaName() (string, error) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "test_" + hex.EncodeToString(b), nil
}

func withSearchPath(dsn string, schema string) string {
	if strings.Contains(dsn, "://") {
		if u, err := url.Parse(dsn); err == nil {
			q := u.Query()
			q.Set("search_path", schema)
			u.RawQuery = q.Encode()
			return u.String()
		}
	}
	return dsn + " search_path=" + schema
}

// NewStore opens a fresh store for a test and closes it on cleanup. When a
// Postgres DSN is configured (env or testcontainer), it opens Postgres in a
// fresh schema so tests cannot interfere with each other. Otherwise it
// opens a throwaway SQLite file.
func NewStore(t *testing.T) *store.SQLStore {
	t.Helper()
	var st *store.SQLStore
	var err error
	if dsn := PostgresDSN(t); dsn != "" {
		st, err = store.OpenPostgres(IsolatedPostgresDSN(t, dsn))
	} else {
		st, err = store.OpenSQLite(filepath.Join(t.TempDir(), "test.db"))
	}
	if err != nil {
		t.Fatalf("open test store: %v", err)
	}
	t.Cleanup(func() { st.Close() })
	return st
}
