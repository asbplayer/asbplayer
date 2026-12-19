// Package server is the HTTP composition root. Feature packages register their
// routes on the shared mux. Non-auth features mount here without touching auth.
package server

import (
	"net/http"

	"github.com/asbplayer/asbplayer/server/internal/auth"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/ops"
	"github.com/asbplayer/asbplayer/server/internal/requestlog"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

type App struct {
	handler http.Handler
}

func (a *App) Handler() http.Handler { return a.handler }

func New(cfg config.Config, st auth.Backend, health ops.HealthStore, signer *token.Signer) (*App, error) {
	mux := http.NewServeMux()
	authApp, err := auth.New(cfg, st, signer)
	if err != nil {
		return nil, err
	}
	authApp.Register(mux)
	protected := http.NewServeMux()
	mux.Handle("/sync/", authApp.RequireScope(token.ScopeSync)(protected))
	ops.New(health).Register(mux)
	// WEBAUTHN_ORIGINS are the passkey RP origins and also cover app-page
	// requests. CORS_ORIGINS adds extension origins that are not RP origins.
	corsOrigins := append(append([]string(nil), cfg.WebAuthnOrigins...), cfg.CORSOrigins...)
	return &App{handler: requestlog.Middleware(withCORS(mux, corsOrigins))}, nil
}

// withCORS allows the configured app and extension origins to call the HTTP
// API. Authentication remains bearer-token based. No cookies are used, so
// credentials are not enabled.
func withCORS(next http.Handler, corsOrigins []string) http.Handler {
	allowed := make(map[string]bool, len(corsOrigins))
	for _, origin := range corsOrigins {
		allowed[origin] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			w.Header().Add("Vary", "Origin")
			if allowed[origin] {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				if r.Method == http.MethodOptions {
					w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
					w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
					w.WriteHeader(http.StatusNoContent)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}
