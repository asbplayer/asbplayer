package auth

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

// sessionService implements the authorization-code + PKCE session layer:
// GET /auth/authorize, POST /token and POST /token/revoke.
type sessionService struct {
	cfg          config.Config
	store        store.SessionStore
	tokens       *tokenIssuer
	now          func() time.Time
	clientScopes map[string][]string
}

func newSessionService(cfg config.Config, st store.SessionStore, signer *token.Signer, now func() time.Time, clientScopes map[string][]string) *sessionService {
	return &sessionService{
		cfg:          cfg,
		store:        st,
		tokens:       newTokenIssuer(signer, cfg.PublicURL, cfg.AccessTTL, now),
		now:          now,
		clientScopes: clientScopes,
	}
}

var allowedScopes = map[string]bool{
	token.ScopeSync: true, token.ScopeMedia: true, token.ScopeAccount: true,
}

// defaultScopes is the full first-party client grant used when the login
// request omits scope. Account management is separate from sync/media so
// restricted clients cannot link methods or revoke sessions.
var defaultScopes = []string{token.ScopeSync, token.ScopeMedia, token.ScopeAccount}

func defaultClientScopes(cfg config.Config) map[string][]string {
	return map[string][]string{
		cfg.SessionClientID: append([]string(nil), defaultScopes...),
	}
}

func effectiveScopes(clientScopes map[string][]string, fam store.RefreshFamily) ([]string, bool) {
	switch fam.ScopeMode {
	case store.ScopeModeDefault:
		scopes, ok := clientScopes[fam.ClientID]
		if !ok {
			return nil, false
		}
		return append([]string(nil), scopes...), true
	case store.ScopeModeExplicit:
		return strings.Fields(fam.Scope), true
	default:
		return nil, false
	}
}

func hasScope(scopes []string, required string) bool {
	for _, scope := range scopes {
		if scope == required {
			return true
		}
	}
	return false
}

func requestedScopes(raw string) ([]string, error) {
	if strings.TrimSpace(raw) == "" {
		return append([]string(nil), defaultScopes...), nil
	}
	out := []string{}
	seen := make(map[string]bool)
	for _, scope := range strings.Fields(raw) {
		if !allowedScopes[scope] {
			return nil, fmt.Errorf("unknown scope %q", scope)
		}
		if seen[scope] {
			continue
		}
		seen[scope] = true
		out = append(out, scope)
	}
	if len(out) == 0 {
		return nil, errors.New("at least one scope is required")
	}
	return out, nil
}

func scopeString(scopes []string) string {
	return strings.Join(scopes, " ")
}

// authorizeHandler implements GET /auth/authorize for the single static
// public client: validates client/redirect/PKCE, creates a login flow, and
// redirects the browser to the client login page.
func (s *sessionService) authorizeHandler(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	clientID := q.Get("client_id")
	redirectURI := q.Get("redirect_uri")
	challenge := q.Get("code_challenge")
	if clientID != s.cfg.SessionClientID || q.Get("response_type") != "code" ||
		!validPKCEChallenge(challenge) || q.Get("code_challenge_method") != "S256" {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "invalid authorize request")
		return
	}
	allowed := false
	for _, u := range s.cfg.SessionRedirectURIs {
		if u == redirectURI {
			allowed = true
			break
		}
	}
	if !allowed {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "redirect_uri not allowed")
		return
	}
	rawScope := strings.TrimSpace(q.Get("scope"))
	scopes, err := requestedScopes(rawScope)
	if err != nil {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_scope", "invalid scope")
		return
	}
	scopeMode := store.ScopeModeDefault
	if rawScope != "" {
		scopeMode = store.ScopeModeExplicit
	}
	now := s.now()
	flowID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "create login flow failed")
		return
	}
	flow := store.LoginFlow{
		ID: flowID, ClientID: clientID, RedirectURI: redirectURI,
		State: q.Get("state"), CodeChallenge: challenge, Mode: store.FlowModeLogin,
		Scopes: scopes, ScopeMode: scopeMode,
		ExpiresAt: now.Add(10 * time.Minute).UnixMilli(), CreatedAt: now.UnixMilli(),
	}
	if err := s.store.CreateLoginFlow(r.Context(), flow); err != nil {
		httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "create login flow failed")
		return
	}
	sep := "?"
	if strings.Contains(s.cfg.ClientLoginURL, "?") {
		sep = "&"
	}
	http.Redirect(w, r, s.cfg.ClientLoginURL+sep+"auth_request_id="+flow.ID.String(), http.StatusFound)
}

type sessionTokenPair struct {
	AccessToken  string      `json:"access_token"`
	TokenType    string      `json:"token_type"`
	ExpiresIn    int64       `json:"expires_in"`
	RefreshToken string      `json:"refresh_token"`
	AccountID    string      `json:"account_id"`
	AMR          []amr.Value `json:"amr"`
	Scope        string      `json:"scope"`
}

var errInvalidGrant = &httpx.APIError{Status: 401, Code: "invalid_grant", Desc: "invalid grant"}

func (s *sessionService) tokenHandler(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		httpx.WriteJSONError(w, 400, "invalid_request", "malformed form")
		return
	}
	switch r.Form.Get("grant_type") {
	case "authorization_code":
		s.exchangeCode(w, r)
	case "refresh_token":
		s.refreshSession(w, r)
	default:
		httpx.WriteJSONError(w, 400, "unsupported_grant_type", "unsupported grant_type")
	}
}

func validPKCEVerifier(verifier string) bool {
	if len(verifier) < 43 || len(verifier) > 128 {
		return false
	}
	for i := 0; i < len(verifier); i++ {
		c := verifier[i]
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
			c == '-' || c == '.' || c == '_' || c == '~' {
			continue
		}
		return false
	}
	return true
}

func validPKCEChallenge(challenge string) bool {
	if len(challenge) != 43 {
		return false
	}
	decoded, err := base64.RawURLEncoding.DecodeString(challenge)
	if err != nil || len(decoded) != sha256.Size {
		return false
	}
	return base64.RawURLEncoding.EncodeToString(decoded) == challenge
}

func pkceValid(verifier, challenge string) bool {
	if !validPKCEVerifier(verifier) || !validPKCEChallenge(challenge) {
		return false
	}
	h := sha256.Sum256([]byte(verifier))
	computed := base64.RawURLEncoding.EncodeToString(h[:])
	return subtle.ConstantTimeCompare([]byte(computed), []byte(challenge)) == 1
}

func (s *sessionService) exchangeCode(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	code := r.Form.Get("code")
	if code == "" {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	flow, err := s.store.GetLoginFlowByCodeHash(ctx, store.HashToken(code))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "login flow lookup failed")
		}
		return
	}
	if flow.ConsumedAt != nil || flow.UserID == uuid.Nil || flow.ExpiresAt <= s.now().UnixMilli() {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	if r.Form.Get("redirect_uri") != flow.RedirectURI ||
		!pkceValid(r.Form.Get("code_verifier"), flow.CodeChallenge) {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	if cid := r.Form.Get("client_id"); cid != "" && cid != flow.ClientID {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	now := s.now()
	refreshPlain, err := token.NewRefreshToken()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	familyScope := scopeString(flow.Scopes)
	familyID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	tokenID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	fam := store.RefreshFamily{
		ID: familyID, AccountID: flow.UserID, ClientID: flow.ClientID, AMR: flow.AMR,
		Scope: familyScope, ScopeMode: flow.ScopeMode, CreatedAt: now.UnixMilli(),
		ExpiresAt: now.Add(s.cfg.RefreshIdle).UnixMilli(),
	}
	scopes, ok := effectiveScopes(s.clientScopes, fam)
	if !ok {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	scope := scopeString(scopes)
	tok := store.SessionRefreshToken{
		ID: tokenID, FamilyID: fam.ID, TokenHash: store.HashToken(refreshPlain),
		CreatedAt: now.UnixMilli(), ExpiresAt: fam.ExpiresAt,
	}
	if _, err := s.store.RedeemLoginFlow(ctx, store.HashToken(code), fam, tok); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "redeem login flow failed")
		}
		return
	}
	access, err := s.tokens.mintAccess(fam.ClientID, flow.UserID, fam.ID, flow.AMR, scope)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token signing failed")
		return
	}
	writeSessionPair(w, sessionTokenPair{
		AccessToken: access, TokenType: "Bearer", ExpiresIn: int64(s.cfg.AccessTTL.Seconds()),
		RefreshToken: refreshPlain, AccountID: flow.UserID.String(), AMR: flow.AMR, Scope: scope,
	})
}

func writeSessionPair(w http.ResponseWriter, p sessionTokenPair) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(200)
	_ = json.NewEncoder(w).Encode(p)
}

func (s *sessionService) refreshSession(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	presented := r.Form.Get("refresh_token")
	if !strings.HasPrefix(presented, "asbr_") {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	oldTok, err := s.store.SessionTokenByHash(ctx, store.HashToken(presented))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "session token lookup failed")
		}
		return
	}
	fam, err := s.store.RefreshFamilyByID(ctx, oldTok.FamilyID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "session family lookup failed")
		}
		return
	}
	if fam.RevokedAt != nil {
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
		return
	}
	now := s.now()
	scopes, ok := effectiveScopes(s.clientScopes, fam)
	if !ok {
		httpx.WriteJSONError(w, 500, "server_error", "token signing failed")
		return
	}
	scope := scopeString(scopes)
	refreshPlain, err := token.NewRefreshToken()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	access, err := s.tokens.mintAccess(fam.ClientID, fam.AccountID, fam.ID, fam.AMR, scope)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token signing failed")
		return
	}
	pair := sessionTokenPair{
		AccessToken: access, TokenType: "Bearer", ExpiresIn: int64(s.cfg.AccessTTL.Seconds()),
		RefreshToken: refreshPlain, AccountID: fam.AccountID.String(), AMR: fam.AMR, Scope: scope,
	}
	nextID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token generation failed")
		return
	}
	next := store.SessionRefreshToken{
		ID: nextID, FamilyID: fam.ID, TokenHash: store.HashToken(refreshPlain),
		CreatedAt: now.UnixMilli(), ExpiresAt: now.Add(s.cfg.RefreshIdle).UnixMilli(),
	}
	out, err := s.store.RotateSessionRefresh(
		ctx,
		oldTok.TokenHash,
		next,
		now.Add(s.cfg.GraceWindow).UnixMilli(),
		now.Add(-s.cfg.RefreshRetention).UnixMilli(),
		now,
	)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "refresh failed")
		return
	}
	switch out.Result {
	case store.SessionRotateOK:
		writeSessionPair(w, pair)
	case store.SessionRotateConflict:
		httpx.WriteJSONError(w, 409, "conflict", "concurrent refresh; retry")
	case store.SessionRotateReused:
		httpx.WriteJSONError(w, 401, "reuse_detected", "refresh token reuse detected; session revoked")
	case store.SessionRotateExpired:
		httpx.WriteJSONError(w, 401, "invalid_grant", "refresh token expired")
	case store.SessionRotateRevoked:
		httpx.WriteJSONError(w, 401, "invalid_grant", "session revoked")
	case store.SessionRotateNotFound:
		httpx.WriteJSONError(w, errInvalidGrant.Status, errInvalidGrant.Code, errInvalidGrant.Desc)
	default:
		httpx.WriteJSONError(w, 500, "server_error", "refresh failed")
	}
}

func (s *sessionService) revokeHandler(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	presented := r.Form.Get("token")
	if presented == "" {
		presented = r.Form.Get("refresh_token")
	}
	tok, err := s.store.SessionTokenByHash(r.Context(), store.HashToken(presented))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		httpx.WriteJSONError(w, 500, "server_error", "token revocation failed")
		return
	}
	if err := s.store.RevokeRefreshFamily(r.Context(), tok.FamilyID, s.now().UnixMilli()); err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "token revocation failed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// codeRedirect builds the client redirect with code+state from a completed flow.
func codeRedirect(redirectURI, code, state string) string {
	sep := "?"
	if strings.Contains(redirectURI, "?") {
		sep = "&"
	}
	return redirectURI + sep + "code=" + url.QueryEscape(code) + "&state=" + url.QueryEscape(state)
}
