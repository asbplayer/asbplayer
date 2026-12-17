package store_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/store"
)

func TestSQLiteStore(t *testing.T) {
	st, err := store.OpenSQLite(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	if err := st.Ping(context.Background()); err != nil {
		t.Fatal(err)
	}
	keyStateChecks(t, st)
}
