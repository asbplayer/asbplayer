package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/requestlog"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/go-jose/go-jose/v5"
	"github.com/go-jose/go-jose/v5/jwt"
)

const (
	oidcFlowTTL       = 10 * time.Minute
	oidcLinkFinishTTL = 5 * time.Minute
	sessionCodeTTL    = 5 * time.Minute
	oidcClockSkew     = 60 * time.Second
	oidcHTTPTimeout   = 10 * time.Second
)

var oidcAllowedAlgorithms = []jose.SignatureAlgorithm{
	jose.RS256, jose.RS384, jose.RS512,
	jose.ES256, jose.ES384, jose.ES512,
	jose.PS256, jose.PS384, jose.PS512,
}

type oidcDiscovery struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	JWKSURI               string `json:"jwks_uri"`
}

type oidcProviderClient struct {
	cfg     config.OIDCProvider
	client  *http.Client
	mu      sync.RWMutex
	doc     *oidcDiscovery
	jwksSet *jose.JSONWebKeySet
}

type oidcService struct {
	cfg       config.Config
	store     Backend
	providers map[string]*oidcProviderClient
	now       func() time.Time
}

func newOIDCService(cfg config.Config, st Backend, now func() time.Time) (*oidcService, error) {
	providers, err := config.NormalizeOIDCProviders(cfg.OIDCProviders)
	if err != nil {
		return nil, err
	}
	svc := &oidcService{
		cfg: cfg, store: st, providers: make(map[string]*oidcProviderClient, len(providers)), now: now,
	}
	for _, provider := range providers {
		svc.providers[provider.ID] = &oidcProviderClient{
			cfg: provider, client: &http.Client{Timeout: oidcHTTPTimeout},
		}
	}
	return svc, nil
}

func randomURLToken(byteLength int) (string, error) {
	b := make([]byte, byteLength)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func oidcError(status int, code, desc string) error {
	return &httpx.APIError{Status: status, Code: code, Desc: desc}
}

func oidcErrorCause(status int, code, desc string, cause error) error {
	return &httpx.APIError{Status: status, Code: code, Desc: desc, Err: cause}
}

// errOIDCUpstream marks failures of the identity provider itself (transport,
// decode, or 5xx responses) as distinct from a rejected token or code, so
// callers can report them as server errors instead of access_denied.
var errOIDCUpstream = errors.New("OIDC upstream failure")

func (s *oidcService) provider(id string) (*oidcProviderClient, error) {
	p, ok := s.providers[id]
	if !ok || p == nil {
		return nil, oidcError(http.StatusBadRequest, "invalid_request", "unknown provider")
	}
	return p, nil
}

func (s *oidcService) callbackURL() string {
	return strings.TrimRight(s.cfg.PublicURL, "/") + "/auth/oidc/callback"
}

func (s *oidcService) validRedirectURI(raw string) bool {
	for _, allowed := range s.cfg.SessionRedirectURIs {
		if raw == allowed {
			return true
		}
	}
	return false
}

func (s *oidcService) providerAuthorizeURL(provider *oidcProviderClient, discovery *oidcDiscovery, callbackURI, state, nonce, verifier string) (string, error) {
	authURL, err := url.Parse(discovery.AuthorizationEndpoint)
	if err != nil {
		return "", err
	}
	q := authURL.Query()
	q.Set("client_id", provider.cfg.ClientID)
	q.Set("redirect_uri", callbackURI)
	q.Set("response_type", "code")
	q.Set("scope", strings.Join(provider.cfg.Scopes, " "))
	q.Set("state", state)
	if provider.cfg.Kind == "oidc" {
		q.Set("nonce", nonce)
		q.Set("code_challenge", pkceChallenge(verifier))
		q.Set("code_challenge_method", "S256")
	}
	authURL.RawQuery = q.Encode()
	return authURL.String(), nil
}

func (s *oidcService) startLogin(ctx context.Context, providerID, redirectURI, codeChallenge string) (redirectURL, appState string, err error) {
	if !s.validRedirectURI(redirectURI) {
		return "", "", oidcError(http.StatusBadRequest, "invalid_request", "redirect_uri not allowed")
	}
	if !validPKCEChallenge(codeChallenge) {
		return "", "", oidcError(http.StatusBadRequest, "invalid_request", "invalid code_challenge")
	}
	provider, err := s.provider(providerID)
	if err != nil {
		return "", "", err
	}
	discovery, err := provider.discover(ctx)
	if err != nil {
		return "", "", err
	}
	appState, err = randomURLToken(32)
	if err != nil {
		return "", "", err
	}
	providerState, err := randomURLToken(32)
	if err != nil {
		return "", "", err
	}
	nonce, err := randomURLToken(32)
	if err != nil {
		return "", "", err
	}
	verifier, err := randomURLToken(32)
	if err != nil {
		return "", "", err
	}
	callbackURI := s.callbackURL()
	redirectURL, err = s.providerAuthorizeURL(provider, discovery, callbackURI, providerState, nonce, verifier)
	if err != nil {
		return "", "", err
	}
	attemptID, err := uuid.NewV7()
	if err != nil {
		return "", "", err
	}
	now := s.now()
	attempt := store.LoginAttempt{
		ID: attemptID, Method: provider.cfg.Kind, RedirectURI: redirectURI, AppState: appState,
		CodeChallenge: codeChallenge, Scopes: append([]string(nil), defaultScopes...),
		ScopeMode: store.ScopeModeDefault, ExpiresAt: now.Add(oidcFlowTTL).UnixMilli(),
		CreatedAt: now.UnixMilli(), OIDCProvider: provider.cfg.ID, OIDCState: providerState,
		OIDCNonce: nonce, OIDCCodeVerifier: verifier, OIDCCallbackURI: callbackURI,
	}
	if err := s.store.CreateLoginAttempt(ctx, attempt); err != nil {
		return "", "", err
	}
	return redirectURL, appState, nil
}

func (s *oidcService) beginLink(ctx context.Context, accountID uuid.UUID, providerID string) (string, error) {
	provider, err := s.provider(providerID)
	if err != nil {
		return "", err
	}
	discovery, err := provider.discover(ctx)
	if err != nil {
		return "", err
	}
	state, err := randomURLToken(32)
	if err != nil {
		return "", err
	}
	nonce, err := randomURLToken(32)
	if err != nil {
		return "", err
	}
	verifier, err := randomURLToken(32)
	if err != nil {
		return "", err
	}
	callbackURI := s.callbackURL()
	authURL, err := s.providerAuthorizeURL(provider, discovery, callbackURI, state, nonce, verifier)
	if err != nil {
		return "", err
	}
	attemptID, err := uuid.NewV7()
	if err != nil {
		return "", err
	}
	now := s.now()
	attempt := store.LinkAttempt{
		ID: attemptID, Method: provider.cfg.Kind, AccountID: accountID,
		ExpiresAt: now.Add(oidcFlowTTL).UnixMilli(), CreatedAt: now.UnixMilli(),
		OIDCProvider: provider.cfg.ID, OIDCState: state, OIDCNonce: nonce,
		OIDCCodeVerifier: verifier, OIDCCallbackURI: callbackURI,
	}
	if err := s.store.CreateLinkAttempt(ctx, attempt); err != nil {
		return "", err
	}
	return authURL, nil
}

func oidcProviderCallbackError(providerError, desc string) error {
	switch providerError {
	case "access_denied", "login_required", "interaction_required", "consent_required", "account_selection_required":
		if desc == "" {
			desc = "identity provider denied login"
		}
		return oidcError(http.StatusUnauthorized, "access_denied", desc)
	default:
		if desc == "" {
			desc = "identity provider request failed"
		}
		return fmt.Errorf("%w: provider error %s: %s", errOIDCUpstream, providerError, desc)
	}
}

func (s *oidcService) verifyProviderResponse(ctx context.Context, providerID, code, providerError, providerDesc, redirectURI, verifier, nonce string, now time.Time) (kind, issuer, subject string, err error) {
	provider, err := s.provider(providerID)
	if err != nil {
		return "", "", "", fmt.Errorf("unknown provider %q in stored attempt", providerID)
	}
	if providerError != "" {
		return "", "", "", oidcProviderCallbackError(providerError, providerDesc)
	}
	if code == "" {
		return "", "", "", oidcError(http.StatusBadRequest, "invalid_request", "code required")
	}
	discovery, err := provider.discover(ctx)
	if err != nil {
		return "", "", "", err
	}
	token, err := provider.exchangeCode(ctx, discovery, code, redirectURI, verifier)
	if err != nil {
		if errors.Is(err, errOIDCUpstream) {
			return "", "", "", err
		}
		return "", "", "", oidcErrorCause(http.StatusUnauthorized, "access_denied", "OIDC token exchange failed", err)
	}
	if provider.cfg.Kind == "oauth2" {
		subject, err = provider.userinfoSubject(ctx, token.AccessToken)
		if err != nil {
			if errors.Is(err, errOIDCUpstream) {
				return "", "", "", err
			}
			return "", "", "", oidcErrorCause(http.StatusUnauthorized, "access_denied", "OAuth userinfo failed", err)
		}
	} else {
		subject, err = provider.verifyIDToken(ctx, discovery, token.IDToken, nonce, now)
		if err != nil {
			if errors.Is(err, errOIDCUpstream) {
				return "", "", "", err
			}
			return "", "", "", oidcErrorCause(http.StatusUnauthorized, "access_denied", "OIDC token verification failed", err)
		}
	}
	return provider.cfg.Kind, provider.cfg.Issuer, subject, nil
}

func (s *oidcService) completeLoginCallback(ctx context.Context, attempt store.LoginAttempt, code, providerError, providerDesc string, now time.Time) (string, error) {
	kind, issuer, subject, err := s.verifyProviderResponse(ctx, attempt.OIDCProvider, code, providerError, providerDesc, attempt.OIDCCallbackURI, attempt.OIDCCodeVerifier, attempt.OIDCNonce, now)
	if err != nil {
		return "", err
	}
	newAccountID, err := uuid.NewV7()
	if err != nil {
		return "", err
	}
	methodID, err := uuid.NewV7()
	if err != nil {
		return "", err
	}
	sessionCode, err := store.NewLoginCode()
	if err != nil {
		return "", err
	}
	codeExpiresAt := now.Add(sessionCodeTTL).UnixMilli()
	if _, err := s.store.CompleteOIDCLoginAttempt(
		ctx, attempt.ID, newAccountID, methodID, kind, issuer, subject,
		store.HashToken(sessionCode), codeExpiresAt, now.UnixMilli(),
	); err != nil {
		return "", err
	}
	return codeRedirect(attempt.RedirectURI, sessionCode, attempt.AppState), nil
}

func (s *oidcService) completeLinkCallback(ctx context.Context, attempt store.LinkAttempt, code, providerError, providerDesc string, now time.Time) (string, error) {
	kind, issuer, subject, err := s.verifyProviderResponse(ctx, attempt.OIDCProvider, code, providerError, providerDesc, attempt.OIDCCallbackURI, attempt.OIDCCodeVerifier, attempt.OIDCNonce, now)
	if err != nil {
		return "", err
	}
	if _, err := s.store.VerifyOIDCLinkAttempt(
		ctx, attempt.ID, kind, issuer, subject, now.UnixMilli(),
		now.Add(oidcLinkFinishTTL).UnixMilli(),
	); err != nil {
		return "", err
	}
	return s.pendingLinkRedirect(attempt.ID), nil
}

func (s *oidcService) callback(ctx context.Context, code, state, providerError, providerErrorDescription string) (location string, err error) {
	if state == "" {
		return "", oidcError(http.StatusBadRequest, "invalid_request", "state required")
	}
	now := s.now()
	loginAttempt, loginErr := s.store.ConsumeOIDCLoginAttempt(ctx, state, now.UnixMilli())
	if loginErr == nil {
		location, err = s.completeLoginCallback(ctx, loginAttempt, code, providerError, providerErrorDescription, now)
		if err != nil {
			return s.clientErrorRedirect(loginAttempt.RedirectURI, loginAttempt.AppState, err), err
		}
		return location, nil
	}
	if !errors.Is(loginErr, store.ErrNotFound) {
		return "", loginErr
	}
	linkAttempt, linkErr := s.store.ConsumeOIDCLinkAttempt(ctx, state, now.UnixMilli())
	if linkErr != nil {
		if errors.Is(linkErr, store.ErrNotFound) {
			return "", oidcError(http.StatusBadRequest, "invalid_request", "unknown or expired OIDC flow")
		}
		return "", linkErr
	}
	location, err = s.completeLinkCallback(ctx, linkAttempt, code, providerError, providerErrorDescription, now)
	if err != nil {
		return s.authErrorRedirect(uuid.Nil, err), err
	}
	return location, nil
}

func (s *oidcService) pendingLinkRedirect(flowID uuid.UUID) string {
	base := s.cfg.ClientLoginURL
	if base == "" {
		base = "/auth"
	}
	u, parseErr := url.Parse(base)
	if parseErr != nil {
		return base
	}
	q := u.Query()
	q.Set("link_flow_id", flowID.String())
	u.RawQuery = q.Encode()
	return u.String()
}

func oidcErrorCode(err error) (code, desc string) {
	code, desc = "server_error", "OIDC request failed"
	var apiErr *httpx.APIError
	if errors.As(err, &apiErr) {
		code, desc = apiErr.Code, apiErr.Desc
	}
	return code, desc
}

func (s *oidcService) clientErrorRedirect(redirectURI, appState string, err error) string {
	u, parseErr := url.Parse(redirectURI)
	if parseErr != nil {
		return redirectURI
	}
	code, desc := oidcErrorCode(err)
	q := u.Query()
	q.Set("error", code)
	q.Set("error_description", desc)
	q.Set("state", appState)
	u.RawQuery = q.Encode()
	return u.String()
}

func (s *oidcService) authErrorRedirect(_ uuid.UUID, err error) string {
	base := s.cfg.ClientLoginURL
	if base == "" {
		base = "/auth"
	}
	u, parseErr := url.Parse(base)
	if parseErr != nil {
		return base
	}
	code, desc := oidcErrorCode(err)
	q := u.Query()
	q.Set("error", code)
	q.Set("error_description", desc)
	u.RawQuery = q.Encode()
	return u.String()
}

func (p *oidcProviderClient) discover(ctx context.Context) (*oidcDiscovery, error) {
	if p.cfg.Kind == "oauth2" {
		return &oidcDiscovery{
			Issuer:                p.cfg.Issuer,
			AuthorizationEndpoint: p.cfg.AuthorizationEndpoint,
			TokenEndpoint:         p.cfg.TokenEndpoint,
		}, nil
	}
	p.mu.RLock()
	if p.doc != nil {
		doc := *p.doc
		p.mu.RUnlock()
		return &doc, nil
	}
	p.mu.RUnlock()
	endpoint := strings.TrimRight(p.cfg.Issuer, "/") + "/.well-known/openid-configuration"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("OIDC discovery: unexpected status %d", resp.StatusCode)
	}
	var doc oidcDiscovery
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&doc); err != nil {
		return nil, fmt.Errorf("OIDC discovery: %w", err)
	}
	if strings.TrimRight(doc.Issuer, "/") != strings.TrimRight(p.cfg.Issuer, "/") {
		return nil, errors.New("OIDC discovery issuer mismatch")
	}
	for _, raw := range []string{doc.AuthorizationEndpoint, doc.TokenEndpoint, doc.JWKSURI} {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme == "" || u.Host == "" {
			return nil, errors.New("OIDC discovery returned invalid endpoint")
		}
	}
	p.mu.Lock()
	p.doc = &doc
	p.mu.Unlock()
	return &doc, nil
}

func (p *oidcProviderClient) fetchJWKS(ctx context.Context, discovery *oidcDiscovery) (*jose.JSONWebKeySet, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, discovery.JWKSURI, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := p.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("OIDC JWKS: unexpected status %d", resp.StatusCode)
	}
	var set jose.JSONWebKeySet
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&set); err != nil {
		return nil, fmt.Errorf("OIDC JWKS: %w", err)
	}
	return &set, nil
}

func (p *oidcProviderClient) jwks(ctx context.Context, discovery *oidcDiscovery, kid string, refresh bool) (*jose.JSONWebKeySet, error) {
	p.mu.RLock()
	if !refresh && p.jwksSet != nil {
		set := p.jwksSet
		p.mu.RUnlock()
		if kid == "" || len(set.Key(kid)) > 0 {
			return set, nil
		}
	} else {
		p.mu.RUnlock()
	}
	set, err := p.fetchJWKS(ctx, discovery)
	if err != nil {
		return nil, err
	}
	p.mu.Lock()
	p.jwksSet = set
	p.mu.Unlock()
	return set, nil
}

type oauthTokenResponse struct {
	IDToken     string `json:"id_token"`
	AccessToken string `json:"access_token"`
}

// oidcHTTPFailureIsUpstream classifies failed provider requests. A 400 with an
// authorization-code rejection is a user failure. Timeouts, rate limits, other
// statuses, and 400 responses caused by client or server configuration are
// upstream failures.
func oidcHTTPFailureIsUpstream(resp *http.Response) bool {
	if resp.StatusCode != http.StatusBadRequest {
		return true
	}
	var body struct {
		Error string `json:"error"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		return false
	}
	switch body.Error {
	case "invalid_client", "unauthorized_client", "invalid_request",
		"unsupported_grant_type", "invalid_scope", "server_error", "temporarily_unavailable":
		return true
	default:
		return false
	}
}

func (p *oidcProviderClient) exchangeCode(ctx context.Context, discovery *oidcDiscovery, code, redirectURI, verifier string) (oauthTokenResponse, error) {
	form := url.Values{
		"grant_type": {"authorization_code"}, "code": {code},
		"redirect_uri": {redirectURI}, "client_id": {p.cfg.ClientID},
		"client_secret": {p.cfg.ClientSecret.Reveal()},
	}
	if p.cfg.Kind == "oidc" {
		form.Set("code_verifier", verifier)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, discovery.TokenEndpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return oauthTokenResponse{}, fmt.Errorf("%w: %w", errOIDCUpstream, err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "asbplayer-server")
	resp, err := p.client.Do(req)
	if err != nil {
		return oauthTokenResponse{}, fmt.Errorf("%w: %w", errOIDCUpstream, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		if oidcHTTPFailureIsUpstream(resp) {
			return oauthTokenResponse{}, fmt.Errorf("%w: token endpoint status %d", errOIDCUpstream, resp.StatusCode)
		}
		return oauthTokenResponse{}, fmt.Errorf("OIDC token endpoint: unexpected status %d", resp.StatusCode)
	}
	var body oauthTokenResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		return oauthTokenResponse{}, fmt.Errorf("%w: token endpoint decode: %w", errOIDCUpstream, err)
	}
	if p.cfg.Kind == "oauth2" {
		if body.AccessToken == "" {
			return oauthTokenResponse{}, fmt.Errorf("%w: token endpoint returned no access_token", errOIDCUpstream)
		}
	} else if body.IDToken == "" {
		return oauthTokenResponse{}, fmt.Errorf("%w: token endpoint returned no id_token", errOIDCUpstream)
	}
	return body, nil
}

func (p *oidcProviderClient) userinfoSubject(ctx context.Context, accessToken string) (string, error) {
	if accessToken == "" {
		return "", fmt.Errorf("%w: missing access token", errOIDCUpstream)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.cfg.UserinfoEndpoint, nil)
	if err != nil {
		return "", fmt.Errorf("%w: %w", errOIDCUpstream, err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("User-Agent", "asbplayer-server")
	resp, err := p.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %w", errOIDCUpstream, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		if oidcHTTPFailureIsUpstream(resp) {
			return "", fmt.Errorf("%w: userinfo endpoint status %d", errOIDCUpstream, resp.StatusCode)
		}
		return "", fmt.Errorf("OAuth userinfo endpoint: unexpected status %d", resp.StatusCode)
	}
	decoder := json.NewDecoder(io.LimitReader(resp.Body, 1<<20))
	decoder.UseNumber()
	var body map[string]any
	if err := decoder.Decode(&body); err != nil {
		return "", fmt.Errorf("%w: userinfo decode: %w", errOIDCUpstream, err)
	}
	field := p.cfg.SubjectField
	if field == "" {
		field = "id"
	}
	var value any = body
	for _, part := range strings.Split(field, ".") {
		current, ok := value.(map[string]any)
		if !ok {
			return "", fmt.Errorf("%w: userinfo missing subject", errOIDCUpstream)
		}
		value, ok = current[part]
		if !ok {
			return "", fmt.Errorf("%w: userinfo missing subject", errOIDCUpstream)
		}
	}
	switch id := value.(type) {
	case string:
		if strings.TrimSpace(id) == "" {
			return "", fmt.Errorf("%w: userinfo empty subject", errOIDCUpstream)
		}
		return id, nil
	case json.Number:
		if id.String() == "" {
			return "", fmt.Errorf("%w: userinfo empty subject", errOIDCUpstream)
		}
		return id.String(), nil
	default:
		return "", fmt.Errorf("%w: userinfo subject must be string or number", errOIDCUpstream)
	}
}

type oidcIDTokenClaims struct {
	Issuer    string          `json:"iss"`
	Subject   string          `json:"sub"`
	Audience  json.RawMessage `json:"aud"`
	Nonce     string          `json:"nonce"`
	ExpiresAt *int64          `json:"exp"`
	IssuedAt  *int64          `json:"iat"`
}

func (p *oidcProviderClient) verifyIDToken(ctx context.Context, discovery *oidcDiscovery, raw, expectedNonce string, now time.Time) (string, error) {
	parsed, err := jwt.ParseSigned(raw, oidcAllowedAlgorithms)
	if err != nil || len(parsed.Headers) != 1 {
		return "", errors.New("invalid ID token JWS")
	}
	header := parsed.Headers[0]
	if header.Algorithm == "" {
		return "", errors.New("missing ID token algorithm")
	}
	authentic := false
	set, jwksErr := p.jwks(ctx, discovery, header.KeyID, false)
	if jwksErr != nil {
		return "", fmt.Errorf("%w: fetch JWKS: %w", errOIDCUpstream, jwksErr)
	}
	if set != nil {
		if header.KeyID != "" {
			for _, key := range set.Key(header.KeyID) {
				if (key.Use != "" && key.Use != "sig") || (key.Algorithm != "" && key.Algorithm != header.Algorithm) {
					continue
				}
				var claims oidcIDTokenClaims
				if err := parsed.Claims(key.Key, &claims); err == nil {
					authentic = true
					if subject, err := p.validateClaims(claims, expectedNonce, now); err == nil {
						return subject, nil
					}
					return "", errors.New("invalid ID token claims")
				}
			}
		} else {
			for _, key := range set.Keys {
				if (key.Use != "" && key.Use != "sig") || (key.Algorithm != "" && key.Algorithm != header.Algorithm) {
					continue
				}
				var claims oidcIDTokenClaims
				if err := parsed.Claims(key.Key, &claims); err == nil {
					authentic = true
					if subject, err := p.validateClaims(claims, expectedNonce, now); err == nil {
						return subject, nil
					}
					return "", errors.New("invalid ID token claims")
				}
			}
		}
	}
	if !authentic && header.KeyID != "" {
		// A rotated key can appear after the cache was populated. Refresh once.
		fresh, refreshErr := p.jwks(ctx, discovery, header.KeyID, true)
		if refreshErr != nil {
			return "", fmt.Errorf("%w: refresh JWKS: %w", errOIDCUpstream, refreshErr)
		}
		if fresh != nil {
			for _, key := range fresh.Key(header.KeyID) {
				if (key.Use != "" && key.Use != "sig") || (key.Algorithm != "" && key.Algorithm != header.Algorithm) {
					continue
				}
				var claims oidcIDTokenClaims
				if err := parsed.Claims(key.Key, &claims); err == nil {
					if subject, err := p.validateClaims(claims, expectedNonce, now); err == nil {
						return subject, nil
					}
					return "", errors.New("invalid ID token claims")
				}
			}
		}
	}
	return "", errors.New("ID token signature verification failed")
}

func (p *oidcProviderClient) validateClaims(claims oidcIDTokenClaims, expectedNonce string, now time.Time) (string, error) {
	if strings.TrimRight(claims.Issuer, "/") != strings.TrimRight(p.cfg.Issuer, "/") || claims.Subject == "" {
		return "", errors.New("invalid issuer or subject")
	}
	if claims.Nonce != expectedNonce {
		return "", errors.New("invalid nonce")
	}
	var audiences []string
	var single string
	if err := json.Unmarshal(claims.Audience, &single); err == nil {
		audiences = []string{single}
	} else if err := json.Unmarshal(claims.Audience, &audiences); err != nil {
		return "", errors.New("invalid audience")
	}
	foundAudience := false
	for _, aud := range audiences {
		if aud == p.cfg.ClientID {
			foundAudience = true
			break
		}
	}
	if !foundAudience || claims.ExpiresAt == nil {
		return "", errors.New("invalid audience or expiry")
	}
	if now.After(time.Unix(*claims.ExpiresAt, 0).Add(oidcClockSkew)) {
		return "", errors.New("expired ID token")
	}
	if claims.IssuedAt != nil && now.Add(oidcClockSkew).Before(time.Unix(*claims.IssuedAt, 0)) {
		return "", errors.New("ID token issued in the future")
	}
	return claims.Subject, nil
}

func writeOIDCError(w http.ResponseWriter, r *http.Request, err error) {
	requestlog.RecordError(r.Context(), err)
	var apiErr *httpx.APIError
	if errors.As(err, &apiErr) {
		httpx.WriteJSONError(w, apiErr.Status, apiErr.Code, apiErr.Desc)
		return
	}
	httpx.WriteJSONError(w, http.StatusInternalServerError, "server_error", "OIDC request failed")
}
