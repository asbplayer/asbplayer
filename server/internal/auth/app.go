// Package auth wires the auth HTTP surface described in api/auth.yaml and api/account.yaml.
// Resource routes are served by the generated strict-server adapter. Login
// and token routes come from the feature services. This file is the
// composition root: it builds services with explicit dependencies and mounts
// only the routes the configuration enables.
package auth

import (
	"fmt"
	"net/http"
	"time"

	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/httpapi/accountapi"
	"github.com/asbplayer/asbplayer/server/internal/httpapi/authapi"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

const maxBodyBytes = 16 << 10

// Backend is the full persistence surface the auth app requires. Individual
// services take only the narrower store port they use.
type Backend interface {
	store.SessionStore
	store.PasskeyStore
	store.AccountStore
	store.OIDCStore
}

type options struct {
	now          func() time.Time
	clientScopes map[string][]string
}

// Option configures the auth app at construction.
type Option func(*options)

// WithClock overrides the clock used by all auth services (tests).
func WithClock(now func() time.Time) Option {
	return func(o *options) { o.now = now }
}

// WithClientScopes overrides the client_id to effective scope policy map.
func WithClientScopes(scopes map[string][]string) Option {
	return func(o *options) { o.clientScopes = scopes }
}

// App is the auth feature. Register mounts its routes on the application
// mux. It does not own the HTTP server or non-auth routes.
type App struct {
	sessions     *sessionService
	passkeys     *passkeyService
	oidc         *oidcService
	verifier     *token.Verifier
	store        Backend
	now          func() time.Time
	clientScopes map[string][]string
}

// New builds the auth feature. Missing feature configuration leaves that
// feature's routes returning not_configured. Invalid configuration fails here
// rather than at request time.
func New(cfg config.Config, st Backend, signer *token.Signer, opts ...Option) (*App, error) {
	o := options{now: time.Now}
	for _, opt := range opts {
		opt(&o)
	}
	now := o.now
	if now == nil {
		now = time.Now
	}

	clientScopes := o.clientScopes
	if clientScopes == nil {
		clientScopes = defaultClientScopes(cfg)
	}
	app := &App{
		verifier: token.NewVerifier(signer, cfg.PublicURL, now), store: st, now: now,
		clientScopes: clientScopes,
	}
	sessionsEnabled := len(cfg.AuthRedirectURIs) > 0
	if sessionsEnabled {
		app.sessions = newSessionService(cfg, st, signer, now, clientScopes)
	}
	if sessionsEnabled && cfg.WebAuthnRPID != "" {
		ps, err := newPasskeyService(cfg, st, now)
		if err != nil {
			return nil, fmt.Errorf("passkey: %w", err)
		}
		app.passkeys = ps
	}
	if len(cfg.OIDCProviders) > 0 {
		oidc, err := newOIDCService(cfg, st, now)
		if err != nil {
			return nil, fmt.Errorf("oidc: %w", err)
		}
		app.oidc = oidc
	}
	return app, nil
}

func (a *App) Register(mux *http.ServeMux) {
	authapi.HandlerWithOptions(&sessionServer{sessions: a.sessions, passkeys: a.passkeys, oidc: a.oidc}, authapi.StdHTTPServerOptions{
		BaseRouter: mux,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "invalid request parameters")
		},
	})
	strict := accountapi.NewStrictHandlerWithOptions(
		&accountHandler{store: a.store, passkeys: a.passkeys, oidc: a.oidc, now: a.now},
		nil,
		accountapi.StrictHTTPServerOptions{
			RequestErrorHandlerFunc:  httpx.WriteRequestError,
			ResponseErrorHandlerFunc: httpx.WriteResponseError,
		},
	)
	bodyChecks := httpx.WithJSONBodyChecks(maxBodyBytes, map[string]int64{
		"/account/auth-methods/passkey/finish": maxPasskeyBodyBytes,
	})
	accountapi.HandlerWithOptions(strict, accountapi.StdHTTPServerOptions{
		BaseRouter:  mux,
		Middlewares: []accountapi.MiddlewareFunc{bodyChecks, a.RequireScope(token.ScopeAccount)},
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "invalid request parameters")
		},
	})
}
