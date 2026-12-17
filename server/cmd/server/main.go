// Command server is the asbplayer backend.
//
// Auth is the first feature area (internal/auth). Future app endpoints
// (settings sync, etc.) mount on the same mux alongside it.
//
// Usage: server [--migrate]. Migrations run on start by default.
// --migrate applies them and exits for the private-infra deploy pipeline.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/server"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

func main() {
	migrateOnly := flag.Bool("migrate", false, "apply migrations and exit")
	flag.Parse()
	if err := run(*migrateOnly); err != nil {
		slog.Error("fatal", "error", err)
		os.Exit(1)
	}
}

func run(migrateOnly bool) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	slog.Info("server configuration", "config", cfg)
	// DATABASE_URL selects Postgres for replicated deployments. Otherwise the
	// process is stateless when using a shared database and signing material,
	// and can run as multiple replicas behind a load balancer.
	var st *store.SQLStore
	if cfg.DatabaseURL != "" {
		st, err = store.OpenPostgres(cfg.DatabaseURL.Reveal())
	} else {
		st, err = store.OpenSQLite(cfg.DatabasePath)
	}
	if err != nil {
		return err
	}
	defer st.Close()
	if migrateOnly {
		slog.Info("migrations applied")
		return nil
	}
	var signer *token.Signer
	if cfg.SigningKeyPEM != "" {
		signer, err = token.NewSigner([]byte(cfg.SigningKeyPEM.Reveal()))
	} else {
		signer, err = token.LoadOrCreateSigner(cfg.SecretsDir)
	}
	if err != nil {
		return err
	}
	srv, err := server.New(cfg, st, st, signer)
	if err != nil {
		return err
	}
	// Signing-key change guard: refuse to start with different key material
	// than recorded in the DB unless ALLOW_KEY_CHANGE=true (rotation).
	if err := st.EnsureKeyState(context.Background(), signer.Kid(), cfg.AllowKeyChange); err != nil {
		return err
	}

	httpServer := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() { errCh <- httpServer.ListenAndServe() }()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	slog.Info("server listening", "addr", cfg.ListenAddr, "public_url", cfg.PublicURL, "webauthn_rp_id", cfg.WebAuthnRPID)
	select {
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-sigCh:
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return httpServer.Shutdown(ctx)
	}
}
