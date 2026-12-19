package auth

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/httpapi/sessionapi"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/requestlog"
)

const maxPasskeyBodyBytes = 1 << 20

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

func decodeJSONBody(w http.ResponseWriter, r *http.Request, limit int64, v any) error {
	if r.Body == nil {
		return io.EOF
	}
	return json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(v)
}

func (s *sessionServer) StartOidcLogin(w http.ResponseWriter, r *http.Request) {
	if s.oidc == nil {
		s.oidcUnavailable(w)
		return
	}
	var req struct {
		Provider      string `json:"provider"`
		RedirectURI   string `json:"redirect_uri"`
		CodeChallenge string `json:"code_challenge"`
	}
	if err := decodeJSONBody(w, r, maxBodyBytes, &req); err != nil {
		httpx.WriteRequestError(w, r, err)
		return
	}
	redirectURL, state, err := s.oidc.startLogin(r.Context(), req.Provider, req.RedirectURI, req.CodeChallenge)
	if err != nil {
		writeOIDCError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"redirect_url": redirectURL, "state": state})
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
		if err == nil {
			err = errors.New("OIDC callback produced no redirect")
		}
		writeOIDCError(w, r, err)
		return
	}
	w.Header().Set("Location", location)
	w.WriteHeader(http.StatusFound)
}

func (s *sessionServer) oidcUnavailable(w http.ResponseWriter) {
	httpx.WriteJSONError(w, http.StatusNotImplemented, "not_configured", "OIDC login is not configured")
}

func writePasskeyJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func (s *sessionServer) writePasskeyServiceError(w http.ResponseWriter, r *http.Request, err error) {
	var apiErr *httpx.APIError
	if errors.As(err, &apiErr) {
		httpx.WriteJSONError(w, apiErr.Status, apiErr.Code, apiErr.Desc)
		return
	}
	switch {
	case errors.Is(err, errPasskeyInvalid):
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "unknown, expired, or invalid ceremony")
	case errors.Is(err, errPasskeyDenied):
		httpx.WriteJSONError(w, http.StatusUnauthorized, "access_denied", "passkey verification failed")
	default:
		requestlog.RecordError(r.Context(), err)
		httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "passkey login failed")
	}
}

func (s *sessionServer) startPasskey(w http.ResponseWriter, r *http.Request, register bool) {
	if s.passkeys == nil {
		s.passkeyUnavailable(w)
		return
	}
	var req struct {
		RedirectURI   string `json:"redirect_uri"`
		CodeChallenge string `json:"code_challenge"`
	}
	if err := decodeJSONBody(w, r, maxBodyBytes, &req); err != nil {
		httpx.WriteRequestError(w, r, err)
		return
	}
	var (
		ceremonyID uuid.UUID
		options    any
		state      string
		err        error
	)
	if register {
		ceremonyID, options, state, err = s.passkeys.startRegistration(r.Context(), req.RedirectURI, req.CodeChallenge)
	} else {
		ceremonyID, options, state, err = s.passkeys.startLogin(r.Context(), req.RedirectURI, req.CodeChallenge)
	}
	if err != nil {
		s.writePasskeyServiceError(w, r, err)
		return
	}
	writePasskeyJSON(w, map[string]any{"ceremony_id": ceremonyID.String(), "options": options, "state": state})
}

func (s *sessionServer) StartPasskeyLogin(w http.ResponseWriter, r *http.Request) {
	s.startPasskey(w, r, false)
}

func (s *sessionServer) StartPasskeyRegistration(w http.ResponseWriter, r *http.Request) {
	s.startPasskey(w, r, true)
}

func (s *sessionServer) finishPasskey(w http.ResponseWriter, r *http.Request, register bool) {
	if s.passkeys == nil {
		s.passkeyUnavailable(w)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPasskeyBodyBytes))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			httpx.WriteJSONError(w, http.StatusRequestEntityTooLarge, "invalid_request", "request body too large")
		} else {
			httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "invalid passkey response")
		}
		return
	}
	var req struct {
		CeremonyID string          `json:"ceremony_id"`
		Credential json.RawMessage `json:"credential"`
	}
	if err := json.Unmarshal(body, &req); err != nil || len(req.Credential) == 0 {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "malformed JSON body")
		return
	}
	ceremonyID, err := uuid.Parse(req.CeremonyID)
	if err != nil {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "invalid ceremony_id")
		return
	}
	var redirectURL string
	if register {
		redirectURL, err = s.passkeys.finishRegistration(r.Context(), ceremonyID, req.Credential)
	} else {
		redirectURL, err = s.passkeys.finishLogin(r.Context(), ceremonyID, req.Credential)
	}
	if err != nil {
		s.writePasskeyServiceError(w, r, err)
		return
	}
	writePasskeyJSON(w, map[string]string{"redirect_url": redirectURL})
}

func (s *sessionServer) FinishPasskeyLogin(w http.ResponseWriter, r *http.Request) {
	s.finishPasskey(w, r, false)
}

func (s *sessionServer) FinishPasskeyRegistration(w http.ResponseWriter, r *http.Request) {
	s.finishPasskey(w, r, true)
}
