package token_test

import (
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/token"
)

func TestLoadOrCreateSignerConcurrent(t *testing.T) {
	dir := t.TempDir()
	kids := make(chan string, 8)
	for i := 0; i < 8; i++ {
		go func() {
			s, err := token.LoadOrCreateSigner(dir)
			if err != nil {
				kids <- "ERR:" + err.Error()
				return
			}
			kids <- s.Kid()
		}()
	}
	first := <-kids
	for i := 0; i < 7; i++ {
		if got := <-kids; got != first {
			t.Fatalf("divergent kids: %q vs %q", got, first)
		}
	}
}

func TestSignerReloadStable(t *testing.T) {
	dir := t.TempDir()
	s1, err := token.LoadOrCreateSigner(dir)
	if err != nil {
		t.Fatal(err)
	}
	s2, err := token.LoadOrCreateSigner(dir)
	if err != nil {
		t.Fatal(err)
	}
	if s1.Kid() != s2.Kid() {
		t.Fatal("reloaded signer differs")
	}
}
