package auth_test

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v5"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/auth"
	"github.com/asbplayer/asbplayer/server/internal/config"
)

type fakeIDP struct {
	server   *httptest.Server
	issuer   string
	clientID string
	key      *ecdsa.PrivateKey
	signer   jose.Signer

	mu          sync.Mutex
	nonce       string
	subject     string
	audience    string
	expiresIn   time.Duration
	tokenForm   url.Values
	tokenStatus int
	tokenError  string
	jwksStatus  int
}

func newFakeIDP(t *testing.T) *fakeIDP {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := jose.NewSigner(
		jose.SigningKey{Algorithm: jose.ES256, Key: key},
		(&jose.SignerOptions{}).WithType("JWT").WithHeader(jose.HeaderKey("kid"), "idp-key"),
	)
	if err != nil {
		t.Fatal(err)
	}
	idp := &fakeIDP{
		clientID: "oidc-client", key: key, signer: signer,
		subject: "idp-subject-1", audience: "oidc-client", expiresIn: time.Hour,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"issuer":                 idp.issuer,
			"authorization_endpoint": idp.issuer + "/authorize",
			"token_endpoint":         idp.issuer + "/token",
			"jwks_uri":               idp.issuer + "/jwks",
		})
	})
	mux.HandleFunc("/jwks", func(w http.ResponseWriter, _ *http.Request) {
		idp.mu.Lock()
		jwksStatus := idp.jwksStatus
		idp.mu.Unlock()
		if jwksStatus != 0 {
			w.WriteHeader(jwksStatus)
			return
		}
		raw, err := json.Marshal(&jose.JSONWebKey{
			Key: &idp.key.PublicKey, KeyID: "idp-key", Algorithm: "ES256", Use: "sig",
		})
		if err != nil {
			t.Error(err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"keys":[` + string(raw) + `]}`))
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, "bad form", http.StatusBadRequest)
			return
		}
		idp.mu.Lock()
		idp.tokenForm = r.Form
		nonce, subject, audience, expiresIn := idp.nonce, idp.subject, idp.audience, idp.expiresIn
		tokenStatus, tokenError := idp.tokenStatus, idp.tokenError
		idp.mu.Unlock()
		if tokenStatus != 0 {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(tokenStatus)
			if tokenError != "" {
				_ = json.NewEncoder(w).Encode(map[string]string{"error": tokenError})
			}
			return
		}
		now := time.Now()
		payload, _ := json.Marshal(map[string]any{
			"iss": idp.issuer, "sub": subject, "aud": audience, "nonce": nonce,
			"iat": now.Unix(), "exp": now.Add(expiresIn).Unix(),
		})
		obj, err := idp.signer.Sign(payload)
		if err != nil {
			http.Error(w, "sign", http.StatusInternalServerError)
			return
		}
		token, _ := obj.CompactSerialize()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"id_token": token, "access_token": "ignored"})
	})
	idp.server = httptest.NewServer(mux)
	idp.issuer = idp.server.URL
	t.Cleanup(idp.server.Close)
	return idp
}

func (idp *fakeIDP) setNonce(nonce string) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.nonce = nonce
}

func (idp *fakeIDP) setSubject(subject string) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.subject = subject
}

func (idp *fakeIDP) setAudience(audience string) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.audience = audience
}

func (idp *fakeIDP) setExpiresIn(expiresIn time.Duration) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.expiresIn = expiresIn
}

func (idp *fakeIDP) setTokenStatus(status int) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.tokenStatus = status
	idp.tokenError = ""
}

func (idp *fakeIDP) setTokenError(status int, code string) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.tokenStatus = status
	idp.tokenError = code
}

func (idp *fakeIDP) setJWKSStatus(status int) {
	idp.mu.Lock()
	defer idp.mu.Unlock()
	idp.jwksStatus = status
}

func oidcProviderConfig(idp *fakeIDP) func(*config.Config) {
	return func(cfg *config.Config) {
		cfg.OIDCProviders = []config.OIDCProvider{{
			ID: "google", Name: "Google", Issuer: idp.issuer,
			ClientID: idp.clientID, ClientSecret: "client-secret",
			Scopes: []string{"openid", "profile"},
		}}
	}
}

func oidcHarness(t *testing.T, idp *fakeIDP) *harness {
	t.Helper()
	return newHarnessWithConfig(t, oidcProviderConfig(idp))
}

func oidcFailingHarness(t *testing.T, idp *fakeIDP) (*harness, *failingPasskeyStore) {
	t.Helper()
	failing := &failingPasskeyStore{}
	h := newHarnessWithStore(t, oidcProviderConfig(idp), func(backend auth.Backend) auth.Backend {
		failing.Backend = backend
		return failing
	})
	return h, failing
}

func startOIDCLogin(t *testing.T, h *harness, provider string) (authURL *url.URL, appState string) {
	t.Helper()
	status, body := h.postJSON(t, "/auth/oidc/start", jsonBody(t, map[string]string{
		"provider": provider, "redirect_uri": clientRedirectURI, "code_challenge": validTestChallenge,
	}))
	if status != 200 {
		t.Fatalf("OIDC start: %d %v", status, body)
	}
	redirectRaw, _ := body["redirect_url"].(string)
	appState, _ = body["state"].(string)
	if redirectRaw == "" || appState == "" {
		t.Fatalf("OIDC start response: %v", body)
	}
	parsed, err := url.Parse(redirectRaw)
	if err != nil {
		t.Fatal(err)
	}
	return parsed, appState
}

func exchangeOIDCCode(t *testing.T, h *harness, callbackLocation, verifier, wantState string) map[string]any {
	t.Helper()
	loc, err := url.Parse(callbackLocation)
	if err != nil {
		t.Fatal(err)
	}
	if loc.Scheme != "https" || loc.Host != "client.example" || loc.Path != "/callback" {
		t.Fatalf("callback location = %q", callbackLocation)
	}
	code := parseCodeRedirect(t, callbackLocation, wantState)
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {clientRedirectURI},
		"client_id":     {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 200 {
		t.Fatalf("code exchange: %d %v", status, tok)
	}
	return tok
}

func expectCallbackJSONError(t *testing.T, h *harness, path string, wantStatus int, wantError string) {
	t.Helper()
	status, hdr, body := h.get(t, path)
	if status != wantStatus {
		t.Fatalf("callback error status: %d %s", status, body)
	}
	if hdr.Get("Location") != "" {
		t.Fatalf("callback JSON error redirected to %q", hdr.Get("Location"))
	}
	var out map[string]any
	if err := json.Unmarshal(body, &out); err != nil {
		t.Fatalf("callback error body: %s", body)
	}
	if out["error"] != wantError {
		t.Fatalf("callback error = %v, want %s (%s)", out["error"], wantError, body)
	}
}

func expectClientCallbackError(t *testing.T, h *harness, path, wantError, wantState string) {
	t.Helper()
	status, hdr, body := h.get(t, path)
	if status != http.StatusFound {
		t.Fatalf("callback error status: %d %s", status, body)
	}
	raw := hdr.Get("Location")
	loc, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	q := loc.Query()
	if loc.Scheme != "https" || loc.Host != "client.example" || loc.Path != "/callback" ||
		q.Get("error") != wantError || q.Get("error_description") == "" || q.Get("state") != wantState {
		t.Fatalf("client callback error redirect = %q, want error=%s state=%s", raw, wantError, wantState)
	}
}

func TestOIDCLoginCreatesAndReusesAccount(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)

	startOIDCLogin := func() (accountID, providerState string) {
		authURL, appState := startOIDCLogin(t, h, "google")
		if authURL.Path != "/authorize" || authURL.Query().Get("client_id") != idp.clientID ||
			authURL.Query().Get("response_type") != "code" ||
			authURL.Query().Get("code_challenge_method") != "S256" ||
			authURL.Query().Get("code_challenge") == "" || authURL.Query().Get("nonce") == "" {
			t.Fatalf("authorize URL = %q", authURL.String())
		}
		providerState = authURL.Query().Get("state")
		if providerState == "" || providerState == appState {
			t.Fatalf("provider state = %q, app state = %q", providerState, appState)
		}
		idp.setNonce(authURL.Query().Get("nonce"))
		status, hdr, body := h.get(t, "/auth/oidc/callback?code=oidc-code&state="+url.QueryEscape(providerState))
		if status != http.StatusFound {
			t.Fatalf("OIDC callback: %d %s", status, body)
		}
		tok := exchangeOIDCCode(t, h, hdr.Get("Location"), testPKCEVerifier, appState)
		amr, _ := tok["amr"].([]any)
		if len(amr) != 1 || amr[0] != "oidc" {
			t.Fatalf("amr = %v", tok["amr"])
		}
		accountID, _ = tok["account_id"].(string)
		if accountID == "" {
			t.Fatalf("account_id missing: %v", tok)
		}
		return accountID, providerState
	}

	firstAccount, firstProviderState := startOIDCLogin()
	methods, err := h.store.ListAuthMethods(t.Context(), uuid.MustParse(firstAccount))
	if err != nil {
		t.Fatal(err)
	}
	if len(methods) != 1 || methods[0].Kind != "oidc" || methods[0].Issuer != idp.issuer ||
		methods[0].Sub != "idp-subject-1" {
		t.Fatalf("methods = %+v", methods)
	}
	idp.mu.Lock()
	tokenForm := idp.tokenForm
	idp.mu.Unlock()
	if tokenForm.Get("client_secret") != "client-secret" || tokenForm.Get("code_verifier") == "" ||
		tokenForm.Get("redirect_uri") != "http://localhost:8080/auth/oidc/callback" {
		t.Fatalf("token form = %v", tokenForm)
	}

	// The provider state is single use after a successful login.
	expectCallbackJSONError(
		t, h, "/auth/oidc/callback?code=replay&state="+url.QueryEscape(firstProviderState),
		http.StatusBadRequest, "invalid_request",
	)

	// Signing in again with the same (issuer, sub) reuses the account.
	if second, _ := startOIDCLogin(); second != firstAccount {
		t.Fatalf("second login account = %q, want %q", second, firstAccount)
	}
}

func finishOIDCLink(t *testing.T, h *harness, linkFlowID, access string) (int, []byte) {
	t.Helper()
	body, err := json.Marshal(map[string]string{"link_flow_id": linkFlowID})
	if err != nil {
		t.Fatal(err)
	}
	return authRequest(t, h, http.MethodPost, "/account/auth-methods/oidc/finish", access, body)
}

func beginOIDCLink(t *testing.T, h *harness, idp *fakeIDP, access string) (state, linkFlowID string) {
	t.Helper()
	beginBody, err := json.Marshal(map[string]string{
		"provider": "google", "redirect_uri": "http://localhost:8080/auth",
	})
	if err != nil {
		t.Fatal(err)
	}
	status, body := authRequest(t, h, http.MethodPost, "/account/auth-methods/oidc/begin", access, beginBody)
	if status != 200 {
		t.Fatalf("begin link: %d %s", status, body)
	}
	var begin struct {
		AuthorizeURL string `json:"authorize_url"`
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	authURL, err := url.Parse(begin.AuthorizeURL)
	if err != nil {
		t.Fatal(err)
	}
	idp.setNonce(authURL.Query().Get("nonce"))
	status, hdr, body := h.get(
		t, "/auth/oidc/callback?code=link-code&state="+url.QueryEscape(authURL.Query().Get("state")),
	)
	if status != http.StatusFound {
		t.Fatalf("link callback: %d %s", status, body)
	}
	loc, err := url.Parse(hdr.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	if loc.Path != "/auth" || loc.Query().Get("error") != "" {
		t.Fatalf("link callback redirect = %q", hdr.Get("Location"))
	}
	linkFlowID = loc.Query().Get("link_flow_id")
	if linkFlowID == "" {
		t.Fatalf("link callback missing link_flow_id: %q", hdr.Get("Location"))
	}
	return authURL.Query().Get("state"), linkFlowID
}

func TestOIDCAccountLinkAndConflict(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)
	accountID, _ := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = accountID
	access, _ := sessionAccessToken(t, h, "")
	idp.setSubject("link-subject")

	badBody, err := json.Marshal(map[string]string{
		"provider": "google", "redirect_uri": "https://evil.example/cb",
	})
	if err != nil {
		t.Fatal(err)
	}
	status, body := authRequest(t, h, http.MethodPost, "/account/auth-methods/oidc/begin", access, badBody)
	if status != http.StatusBadRequest || !jsonContains(body, "invalid_request") {
		t.Fatalf("unapproved link redirect: %d %s", status, body)
	}

	state, linkFlowID := beginOIDCLink(t, h, idp, access)

	// The callback only records the verified identity. The account that
	// started the flow finishes the link with its own session.
	status, body = authRequest(t, h, http.MethodGet, "/account/auth-methods", access, nil)
	if status != 200 {
		t.Fatalf("list before link finish: %d %s", status, body)
	}
	var list struct {
		AuthMethods []map[string]any `json:"auth_methods"`
	}
	if err := json.Unmarshal(body, &list); err != nil {
		t.Fatal(err)
	}
	if len(list.AuthMethods) != 1 {
		t.Fatalf("methods before link finish: %s", body)
	}
	status, body = finishOIDCLink(t, h, linkFlowID, "")
	if status != 401 {
		t.Fatalf("unauthenticated finish: %d %s", status, body)
	}
	status, body = finishOIDCLink(t, h, linkFlowID, access)
	if status != 200 {
		t.Fatalf("finish link: %d %s", status, body)
	}
	var linked struct {
		Kind   string `json:"kind"`
		Issuer string `json:"issuer"`
	}
	if err := json.Unmarshal(body, &linked); err != nil {
		t.Fatal(err)
	}
	if linked.Kind != "oidc" || linked.Issuer != idp.issuer {
		t.Fatalf("linked method: %s", body)
	}
	status, body = authRequest(t, h, http.MethodGet, "/account/auth-methods", access, nil)
	if status != 200 {
		t.Fatalf("list after link: %d %s", status, body)
	}
	if err := json.Unmarshal(body, &list); err != nil {
		t.Fatal(err)
	}
	oidcLinked := false
	for _, method := range list.AuthMethods {
		if method["kind"] == "oidc" && method["issuer"] == idp.issuer {
			oidcLinked = true
		}
	}
	if len(list.AuthMethods) != 2 || !oidcLinked {
		t.Fatalf("methods after link: %s", body)
	}
	// Both the pending-link completion and the provider state are single use.
	status, body = finishOIDCLink(t, h, linkFlowID, access)
	if status != 404 {
		t.Fatalf("replayed finish: %d %s", status, body)
	}
	expectCallbackJSONError(
		t, h, "/auth/oidc/callback?code=replay&state="+url.QueryEscape(state),
		http.StatusBadRequest, "invalid_request",
	)

	// Re-linking the same identity to the same account also conflicts.
	_, duplicateFlowID := beginOIDCLink(t, h, idp, access)
	status, body = finishOIDCLink(t, h, duplicateFlowID, access)
	if status != 409 || !jsonContains(body, "identity_conflict") {
		t.Fatalf("duplicate relink: %d %s", status, body)
	}
	methods, err := h.store.ListAuthMethods(t.Context(), accountID)
	if err != nil {
		t.Fatal(err)
	}
	if len(methods) != 2 {
		t.Fatalf("duplicate relink changed methods: %+v", methods)
	}

	// The same identity cannot be linked to a different account, and a pending
	// link cannot be completed with another account's session.
	secondAccount, _ := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = secondAccount
	secondAccess, _ := sessionAccessToken(t, h, "")
	_, secondFlowID := beginOIDCLink(t, h, idp, secondAccess)
	status, body = finishOIDCLink(t, h, secondFlowID, access)
	if status != 404 {
		t.Fatalf("cross-account finish: %d %s", status, body)
	}
	status, body = finishOIDCLink(t, h, secondFlowID, secondAccess)
	if status != 409 {
		t.Fatalf("link conflict: %d %s", status, body)
	}
	if string(body) == "" || !jsonContains(body, "identity_conflict") {
		t.Fatalf("link conflict body: %s", body)
	}

	// A pending link expires if not completed promptly.
	idp.setSubject("expired-subject")
	thirdAccount, _ := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = thirdAccount
	thirdAccess, _ := sessionAccessToken(t, h, "")
	_, thirdFlowID := beginOIDCLink(t, h, idp, thirdAccess)
	h.now = h.now.Add(6 * time.Minute)
	status, body = finishOIDCLink(t, h, thirdFlowID, thirdAccess)
	if status != 404 {
		t.Fatalf("expired finish: %d %s", status, body)
	}
}

func jsonContains(body []byte, needle string) bool {
	var out map[string]any
	if err := json.Unmarshal(body, &out); err != nil {
		return false
	}
	s, _ := out["error"].(string)
	return s == needle
}

func TestOIDCLinkCallbackErrorRedirectsToAccountPage(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)
	accountID, _ := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = accountID
	access, _ := sessionAccessToken(t, h, "")

	beginBody, err := json.Marshal(map[string]string{
		"provider": "google", "redirect_uri": "http://localhost:8080/auth",
	})
	if err != nil {
		t.Fatal(err)
	}
	status, body := authRequest(t, h, http.MethodPost, "/account/auth-methods/oidc/begin", access, beginBody)
	if status != 200 {
		t.Fatalf("begin link: %d %s", status, body)
	}
	var begin struct {
		AuthorizeURL string `json:"authorize_url"`
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	authURL, err := url.Parse(begin.AuthorizeURL)
	if err != nil {
		t.Fatal(err)
	}
	state := authURL.Query().Get("state")
	status, hdr, body := h.get(t, "/auth/oidc/callback?error=access_denied&state="+url.QueryEscape(state))
	if status != http.StatusFound {
		t.Fatalf("link callback error status: %d %s", status, body)
	}
	loc, err := url.Parse(hdr.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	if loc.Path != "/auth" || loc.Query().Get("error") != "access_denied" ||
		loc.Query().Get("error_description") == "" {
		t.Fatalf("link callback error redirect = %q", hdr.Get("Location"))
	}
	expectCallbackJSONError(
		t, h, "/auth/oidc/callback?code=replay&state="+url.QueryEscape(state),
		http.StatusBadRequest, "invalid_request",
	)
}

func expectOIDCCallbackServerError(t *testing.T, h *harness, idp *fakeIDP, beforeCallback func()) {
	t.Helper()
	authURL, appState := startOIDCLogin(t, h, "google")
	idp.setNonce(authURL.Query().Get("nonce"))
	if beforeCallback != nil {
		beforeCallback()
	}
	expectClientCallbackError(
		t, h,
		"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
		"server_error", appState,
	)
}

func TestOIDCStartStoreFailureIs500(t *testing.T) {
	idp := newFakeIDP(t)
	h, failing := oidcFailingHarness(t, idp)
	failing.failCreateLoginAttempt = true
	status, body := h.postJSON(t, "/auth/oidc/start", jsonBody(t, map[string]string{
		"provider": "google", "redirect_uri": clientRedirectURI, "code_challenge": validTestChallenge,
	}))
	if status != http.StatusInternalServerError || body["error"] != "server_error" {
		t.Fatalf("start with failing store: %d %v", status, body)
	}
}

func TestOIDCCallbackUpstreamFailuresAreServerError(t *testing.T) {
	t.Run("token endpoint 500", func(t *testing.T) {
		idp := newFakeIDP(t)
		h := oidcHarness(t, idp)
		expectOIDCCallbackServerError(t, h, idp, func() { idp.setTokenStatus(http.StatusInternalServerError) })
	})
	t.Run("token endpoint rate limited", func(t *testing.T) {
		idp := newFakeIDP(t)
		h := oidcHarness(t, idp)
		expectOIDCCallbackServerError(t, h, idp, func() { idp.setTokenStatus(http.StatusTooManyRequests) })
	})
	t.Run("token endpoint invalid client", func(t *testing.T) {
		idp := newFakeIDP(t)
		h := oidcHarness(t, idp)
		expectOIDCCallbackServerError(t, h, idp, func() { idp.setTokenError(http.StatusForbidden, "invalid_client") })
	})
	t.Run("jwks 500", func(t *testing.T) {
		idp := newFakeIDP(t)
		h := oidcHarness(t, idp)
		expectOIDCCallbackServerError(t, h, idp, func() { idp.setJWKSStatus(http.StatusInternalServerError) })
	})
	t.Run("complete login attempt fails", func(t *testing.T) {
		idp := newFakeIDP(t)
		h, failing := oidcFailingHarness(t, idp)
		failing.failCompleteOIDCLoginAttempt = true
		expectOIDCCallbackClientError := func() {
			authURL, appState := startOIDCLogin(t, h, "google")
			idp.setNonce(authURL.Query().Get("nonce"))
			expectClientCallbackError(
				t, h,
				"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
				"server_error", appState,
			)
		}
		expectOIDCCallbackClientError()
	})
	t.Run("pending login attempt lookup fails", func(t *testing.T) {
		idp := newFakeIDP(t)
		h, failing := oidcFailingHarness(t, idp)
		failing.failConsumeOIDCLoginAttempt = true
		authURL, _ := startOIDCLogin(t, h, "google")
		expectCallbackJSONError(
			t, h,
			"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
			http.StatusInternalServerError, "server_error",
		)
	})
}

type fakeOAuth2IDP struct {
	server   *httptest.Server
	userinfo string

	mu      sync.Mutex
	form    url.Values
	authz   string
	authHdr string
}

func newFakeOAuth2IDP(t *testing.T, userinfo string) *fakeOAuth2IDP {
	t.Helper()
	idp := &fakeOAuth2IDP{userinfo: userinfo}
	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, "bad form", http.StatusBadRequest)
			return
		}
		idp.mu.Lock()
		idp.form = r.Form
		idp.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"access_token":"oauth-access-token","token_type":"Bearer"}`))
	})
	mux.HandleFunc("/userinfo", func(w http.ResponseWriter, r *http.Request) {
		idp.mu.Lock()
		idp.authHdr = r.Header.Get("Authorization")
		idp.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(idp.userinfo))
	})
	idp.server = httptest.NewServer(mux)
	t.Cleanup(idp.server.Close)
	return idp
}

func TestOAuth2ProvidersLogin(t *testing.T) {
	tests := []struct {
		id       string
		issuer   string
		userinfo string
		scope    string
		subject  string
	}{
		{id: "github", issuer: "https://github.com", userinfo: `{"id":123456789012345678,"login":"octocat"}`, scope: "read:user", subject: "123456789012345678"},
		{id: "discord", issuer: "https://discord.com", userinfo: `{"id":"987654321098765432","username":"discord-user"}`, scope: "identify", subject: "987654321098765432"},
	}
	for _, tc := range tests {
		t.Run(tc.id, func(t *testing.T) {
			idp := newFakeOAuth2IDP(t, tc.userinfo)
			h := newHarnessWithConfig(t, func(cfg *config.Config) {
				cfg.OIDCProviders = []config.OIDCProvider{{
					ID: tc.id, Name: tc.id, Kind: "oauth2", Issuer: tc.issuer,
					ClientID: tc.id + "-client", ClientSecret: "client-secret",
					Scopes:                []string{tc.scope},
					AuthorizationEndpoint: idp.server.URL + "/authorize",
					TokenEndpoint:         idp.server.URL + "/token",
					UserinfoEndpoint:      idp.server.URL + "/userinfo",
				}}
			})
			authURL, appState := startOIDCLogin(t, h, tc.id)
			if authURL.Path != "/authorize" || authURL.Query().Get("client_id") != tc.id+"-client" ||
				authURL.Query().Get("scope") != tc.scope || authURL.Query().Get("nonce") != "" ||
				authURL.Query().Get("code_challenge") != "" {
				t.Fatalf("authorize URL = %q", authURL.String())
			}
			status, hdr, body := h.get(
				t, "/auth/oidc/callback?code=oauth-code&state="+url.QueryEscape(authURL.Query().Get("state")),
			)
			if status != http.StatusFound {
				t.Fatalf("callback: %d %s", status, body)
			}
			tok := exchangeOIDCCode(t, h, hdr.Get("Location"), testPKCEVerifier, appState)
			accountID, _ := tok["account_id"].(string)
			if accountID == "" {
				t.Fatalf("token = %v", tok)
			}
			methods, err := h.store.ListAuthMethods(t.Context(), uuid.MustParse(accountID))
			if err != nil {
				t.Fatal(err)
			}
			if len(methods) != 1 || methods[0].Kind != "oauth2" || methods[0].Issuer != tc.issuer ||
				methods[0].Sub != tc.subject {
				t.Fatalf("methods = %+v", methods)
			}
			idp.mu.Lock()
			form, authHdr := idp.form, idp.authHdr
			idp.mu.Unlock()
			if form.Get("client_secret") != "client-secret" || form.Get("code_verifier") != "" ||
				authHdr != "Bearer oauth-access-token" {
				t.Fatalf("token form=%v auth=%q", form, authHdr)
			}
		})
	}
}

func TestOIDCStartErrors(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)
	for _, tc := range []struct {
		name string
		body map[string]string
	}{
		{
			name: "unknown provider",
			body: map[string]string{"provider": "unknown", "redirect_uri": clientRedirectURI, "code_challenge": validTestChallenge},
		},
		{
			name: "disallowed redirect",
			body: map[string]string{"provider": "google", "redirect_uri": "https://evil.example/callback", "code_challenge": validTestChallenge},
		},
		{
			name: "short challenge",
			body: map[string]string{"provider": "google", "redirect_uri": clientRedirectURI, "code_challenge": "too-short"},
		},
		{
			name: "invalid challenge",
			body: map[string]string{"provider": "google", "redirect_uri": clientRedirectURI, "code_challenge": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA!"},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			status, body := h.postJSON(t, "/auth/oidc/start", jsonBody(t, tc.body))
			if status != http.StatusBadRequest || body["error"] != "invalid_request" {
				t.Fatalf("start %s: %d %v", tc.name, status, body)
			}
		})
	}
}

func TestOIDCCallbackErrors(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)

	// Unknown state.
	expectCallbackJSONError(t, h, "/auth/oidc/callback?code=x&state=unknown", http.StatusBadRequest, "invalid_request")

	// Provider error with a valid state redirects to the client with app state.
	authURL, appState := startOIDCLogin(t, h, "google")
	state := authURL.Query().Get("state")
	expectClientCallbackError(
		t, h, "/auth/oidc/callback?error=access_denied&state="+url.QueryEscape(state),
		"access_denied", appState,
	)
	// State was consumed.
	expectCallbackJSONError(
		t, h, "/auth/oidc/callback?code=x&state="+url.QueryEscape(state),
		http.StatusBadRequest, "invalid_request",
	)

	// Provider-side failures are not user denials.
	authURL, appState = startOIDCLogin(t, h, "google")
	expectClientCallbackError(
		t, h,
		"/auth/oidc/callback?error=server_error&state="+url.QueryEscape(authURL.Query().Get("state")),
		"server_error", appState,
	)

	// Rejected authorization codes remain access_denied.
	authURL, appState = startOIDCLogin(t, h, "google")
	idp.setTokenStatus(http.StatusBadRequest)
	expectClientCallbackError(
		t, h,
		"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
		"access_denied", appState,
	)
	idp.setTokenStatus(0)

	// Invalid nonce consumes state and fails verification.
	authURL, appState = startOIDCLogin(t, h, "google")
	state = authURL.Query().Get("state")
	idp.setNonce("wrong-nonce")
	expectClientCallbackError(
		t, h, "/auth/oidc/callback?code=x&state="+url.QueryEscape(state),
		"access_denied", appState,
	)

	// Wrong audience and expired ID token are rejected.
	for _, tc := range []struct {
		name  string
		setup func()
	}{
		{name: "wrong audience", setup: func() { idp.setAudience("other-client") }},
		{name: "expired token", setup: func() { idp.setAudience(idp.clientID); idp.setExpiresIn(-2 * time.Hour) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			authURL, appState := startOIDCLogin(t, h, "google")
			idp.setNonce(authURL.Query().Get("nonce"))
			tc.setup()
			expectClientCallbackError(
				t, h,
				"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
				"access_denied", appState,
			)
		})
	}
}

func TestOIDCExpiredAttemptRejected(t *testing.T) {
	idp := newFakeIDP(t)
	h := oidcHarness(t, idp)
	authURL, _ := startOIDCLogin(t, h, "google")
	h.now = h.now.Add(11 * time.Minute)
	expectCallbackJSONError(
		t, h,
		"/auth/oidc/callback?code=x&state="+url.QueryEscape(authURL.Query().Get("state")),
		http.StatusBadRequest, "invalid_request",
	)
}
