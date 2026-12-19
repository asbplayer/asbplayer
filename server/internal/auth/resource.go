package auth

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/requestlog"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

type principalContextKey struct{}

// PrincipalFromContext returns the verified principal attached by RequireAuth
// or RequireScope.
func PrincipalFromContext(ctx context.Context) (token.AccessClaims, bool) {
	principal, ok := ctx.Value(principalContextKey{}).(token.AccessClaims)
	return principal, ok
}

// RequireAuth verifies a bearer access token and attaches its principal to
// the request context.
func (a *App) RequireAuth() func(http.Handler) http.Handler {
	return a.requireScopes(nil)
}

// RequireScope verifies a bearer access token, requires the given scope, and
// attaches its principal to the request context.
func (a *App) RequireScope(scope string) func(http.Handler) http.Handler {
	return a.requireScopes([]string{scope})
}

// RequireScopes verifies a bearer access token and requires every listed
// scope.
func (a *App) RequireScopes(scopes ...string) func(http.Handler) http.Handler {
	return a.requireScopes(scopes)
}

func (a *App) requireScopes(requiredScopes []string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if a == nil || a.verifier == nil {
				httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "auth verifier is not configured")
				return
			}
			raw, ok := bearerToken(r)
			if !ok {
				writeAuthUnauthorized(w)
				return
			}
			claims, err := a.verifier.Verify(raw)
			if err != nil {
				writeAuthUnauthorized(w)
				return
			}
			family, err := a.store.RefreshFamilyByID(r.Context(), claims.FamilyID)
			if err != nil {
				if errors.Is(err, store.ErrNotFound) {
					writeAuthUnauthorized(w)
					return
				}
				requestlog.RecordError(r.Context(), err)
				httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "session lookup failed")
				return
			}
			if family.RevokedAt != nil || family.AccountID != claims.AccountID ||
				family.ExpiresAt <= a.now().UnixMilli() ||
				claims.ClientID == "" || claims.ClientID != family.ClientID {
				writeAuthUnauthorized(w)
				return
			}
			scopes, ok := effectiveScopes(a.clientScopes, family)
			if !ok {
				requestlog.RecordError(r.Context(), errors.New("effective scopes unavailable for client"))
				httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "session lookup failed")
				return
			}
			for _, requiredScope := range requiredScopes {
				if !hasScope(scopes, requiredScope) {
					w.Header().Set(
						"WWW-Authenticate",
						fmt.Sprintf(`Bearer error="insufficient_scope", scope=%q`, requiredScope),
					)
					httpx.WriteJSONError(
						w,
						http.StatusForbidden,
						"insufficient_scope",
						"missing required scope: "+requiredScope,
					)
					return
				}
			}
			ctx := context.WithValue(r.Context(), principalContextKey{}, claims)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func bearerToken(r *http.Request) (string, bool) {
	parts := strings.Fields(r.Header.Get("Authorization"))
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || parts[1] == "" {
		return "", false
	}
	return parts[1], true
}

func writeAuthUnauthorized(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", `Bearer error="invalid_token"`)
	httpx.WriteJSONError(w, http.StatusUnauthorized, "invalid_token", "missing or invalid access token")
}
