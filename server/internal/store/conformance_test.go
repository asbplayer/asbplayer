package store_test

import (
	"context"
	"sync"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/testsupport"
)

type keyStateStore interface {
	EnsureKeyState(ctx context.Context, kid string, allowChange bool) error
}

func keyStateChecks(t *testing.T, st keyStateStore) {
	t.Helper()
	ctx := context.Background()
	if err := st.EnsureKeyState(ctx, "kid1", false); err != nil {
		t.Fatal(err)
	}
	if err := st.EnsureKeyState(ctx, "kid1", false); err != nil {
		t.Fatal(err)
	}
	if err := st.EnsureKeyState(ctx, "kid2", false); err == nil {
		t.Fatal("changed key accepted without allowChange")
	}
	if err := st.EnsureKeyState(ctx, "kid2", true); err != nil {
		t.Fatalf("allowChange update: %v", err)
	}
}

// TestPostgresConcurrentBoot is the regression test for the multi-replica
// boot race: N processes opening a fresh database simultaneously must all
// succeed (goose serializes schema application with an advisory lock).
func TestPostgresConcurrentBoot(t *testing.T) {
	dsn := testsupport.PostgresDSN(t)
	if dsn == "" {
		t.Skip("postgres tests disabled (set ASB_TEST_POSTGRES_DSN or ASB_TEST_USE_TESTCONTAINERS=1)")
	}
	dsn = testsupport.IsolatedPostgresDSN(t, dsn)

	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			st, err := store.OpenPostgres(dsn)
			if err != nil {
				errs <- err
				return
			}
			defer st.Close()
			if err := st.Ping(context.Background()); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent boot: %v", err)
	}
}

// TestPostgresStore runs against a real Postgres when ASB_TEST_POSTGRES_DSN
// is set, in a schema isolated from other tests.
func TestPostgresStore(t *testing.T) {
	dsn := testsupport.PostgresDSN(t)
	if dsn == "" {
		t.Skip("postgres tests disabled (set ASB_TEST_POSTGRES_DSN or ASB_TEST_USE_TESTCONTAINERS=1)")
	}
	dsn = testsupport.IsolatedPostgresDSN(t, dsn)
	st, err := store.OpenPostgres(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if err := st.Ping(context.Background()); err != nil {
		t.Fatal(err)
	}

	keyStateChecks(t, st)
}

// TestPostgresSchemaIsolation proves two stores opened through different
// isolated DSNs do not share tables. The key_state row is a singleton, so
// recording different kids in each store would fail if they shared a schema.
func TestPostgresSchemaIsolation(t *testing.T) {
	dsn := testsupport.PostgresDSN(t)
	if dsn == "" {
		t.Skip("postgres tests disabled (set ASB_TEST_POSTGRES_DSN or ASB_TEST_USE_TESTCONTAINERS=1)")
	}
	ctx := context.Background()
	for _, kid := range []string{"kid-a", "kid-b"} {
		st, err := store.OpenPostgres(testsupport.IsolatedPostgresDSN(t, dsn))
		if err != nil {
			t.Fatal(err)
		}
		defer st.Close()
		if err := st.EnsureKeyState(ctx, kid, false); err != nil {
			t.Fatalf("record key state %q in isolated schema: %v", kid, err)
		}
	}
}
