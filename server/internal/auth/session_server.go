package auth

import (
	"net/http"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/httpapi/sessionapi"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/requestlog"
)

// sessionServer implements the generated raw session interface by routing
// session, passkey, and OIDC requests to their services.
type sessionServer struct {
	sessions *sessionService
	passkeys *passkeyService
	oidc     *oidcService
}

var _ sessionapi.ServerInterface = (*sessionServer)(nil)

func (s *sessionServer) sessionUnavailable(w http.ResponseWriter) {
	httpx.WriteJSONError(w, http.StatusNotImplemented, "not_configured", "auth endpoints are not configured")
}

func (s *sessionServer) passkeyUnavailable(w http.ResponseWriter) {
	httpx.WriteJSONError(w, http.StatusNotImplemented, "not_configured", "passkey login is not configured")
}

func (s *sessionServer) Authorize(w http.ResponseWriter, r *http.Request, _ sessionapi.AuthorizeParams) {
	if s.sessions == nil {
		s.sessionUnavailable(w)
		return
	}
	s.sessions.authorizeHandler(w, r)
}

func (s *sessionServer) Token(w http.ResponseWriter, r *http.Request) {
	if s.sessions == nil {
		s.sessionUnavailable(w)
		return
	}
	s.sessions.tokenHandler(w, r)
}

func (s *sessionServer) RevokeToken(w http.ResponseWriter, r *http.Request) {
	if s.sessions == nil {
		s.sessionUnavailable(w)
		return
	}
	s.sessions.revokeHandler(w, r)
}

func (s *sessionServer) PasskeyBegin(w http.ResponseWriter, r *http.Request, params sessionapi.PasskeyBeginParams) {
	if s.passkeys == nil {
		s.passkeyUnavailable(w)
		return
	}
	s.passkeys.begin(w, r, params.AuthRequestId, params.FlowVerifier)
}

func (s *sessionServer) PasskeyFinish(w http.ResponseWriter, r *http.Request, params sessionapi.PasskeyFinishParams) {
	if s.passkeys == nil {
		s.passkeyUnavailable(w)
		return
	}
	s.passkeys.finish(w, r, params.CeremonyId)
}

func (s *sessionServer) oidcUnavailable(w http.ResponseWriter) {
	httpx.WriteJSONError(w, http.StatusNotImplemented, "not_configured", "OIDC login is not configured")
}

func (s *sessionServer) BeginOidcLogin(w http.ResponseWriter, r *http.Request, params sessionapi.BeginOidcLoginParams) {
	if s.oidc == nil {
		s.oidcUnavailable(w)
		return
	}
	location, err := s.oidc.beginLogin(r.Context(), params.AuthRequestId, params.Provider, params.FlowVerifier)
	if err != nil {
		writeOIDCError(w, r, err)
		return
	}
	w.Header().Set("Location", location)
	w.WriteHeader(http.StatusFound)
}

func (s *sessionServer) OidcCallback(w http.ResponseWriter, r *http.Request, params sessionapi.OidcCallbackParams) {
	if s.oidc == nil {
		s.oidcUnavailable(w)
		return
	}
	value := func(p *string) string {
		if p == nil {
			return ""
		}
		return *p
	}
	location, err := s.oidc.callback(
		r.Context(),
		value(params.Code),
		value(params.State),
		value(params.Error),
		value(params.ErrorDescription),
	)
	if err != nil {
		requestlog.RecordError(r.Context(), err)
	}
	if location == "" {
		location = s.oidc.authErrorRedirect(uuid.Nil, err)
	}
	w.Header().Set("Location", location)
	w.WriteHeader(http.StatusFound)
}
