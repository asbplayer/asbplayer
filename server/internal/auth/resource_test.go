package auth_test

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/auth"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

func sessionAccessToken(t *testing.T, h *harness, scope string) (accessToken, refreshToken string) {
	t.Helper()
	verifier := base64.RawURLEncoding.EncodeToString([]byte("0123456789abcdef0123456789abcdef"))
	challenge := sha256.Sum256([]byte(verifier))
	query := url.Values{
		"client_id":             {"test-client"},
		"redirect_uri":          {"https://client.example/callback"},
		"response_type":         {"code"},
		"state":                 {"xyz"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(challenge[:])},
		"code_challenge_method": {"S256"},
	}
	if scope != "" {
		query.Set("scope", scope)
	}
	status, hdr, _ := h.get(t, "/auth/authorize?"+query.Encode())
	if status != http.StatusFound {
		t.Fatalf("authorize: %d", status)
	}
	loc, err := url.Parse(hdr.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	flowID := loc.Query().Get("auth_request_id")
	authCode, _, _, err := h.store.CompleteLoginFlow(context.Background(), uuid.MustParse(flowID), h.userID, []amr.Value{amr.WebAuthn})
	if err != nil {
		t.Fatal(err)
	}
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {authCode},
		"redirect_uri":  {"https://client.example/callback"},
		"client_id":     {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 200 {
		t.Fatalf("token: %d %v", status, tok)
	}
	return tok["access_token"].(string), tok["refresh_token"].(string)
}

func TestRequireScope(t *testing.T) {
	h := newHarness(t)
	var principal token.AccessClaims
	called := false
	protected := h.app.RequireScope(token.ScopeSync)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		var ok bool
		principal, ok = auth.PrincipalFromContext(r.Context())
		if !ok {
			t.Fatal("principal missing from context")
		}
		w.WriteHeader(http.StatusNoContent)
	}))

	request := func(authorization string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/sync/push", nil)
		if authorization != "" {
			req.Header.Set("Authorization", authorization)
		}
		rec := httptest.NewRecorder()
		protected.ServeHTTP(rec, req)
		return rec
	}

	for _, header := range []string{"", "Basic abc", "Bearer", "Bearer not-a-jwt"} {
		rec := request(header)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("%q: status %d %s", header, rec.Code, rec.Body.String())
		}
		var out map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if out["error"] != "invalid_token" || out["error_description"] == "" {
			t.Fatalf("%q: body %v", header, out)
		}
		if !strings.Contains(rec.Header().Get("WWW-Authenticate"), "invalid_token") {
			t.Fatalf("%q: WWW-Authenticate %q", header, rec.Header().Get("WWW-Authenticate"))
		}
	}
	if called {
		t.Fatal("handler called for invalid token")
	}

	mediaAccess, _ := sessionAccessToken(t, h, token.ScopeMedia)
	rec := request("Bearer " + mediaAccess)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("wrong scope: %d %s", rec.Code, rec.Body.String())
	}
	var out map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if out["error"] != "insufficient_scope" || !strings.Contains(out["error_description"], token.ScopeSync) {
		t.Fatalf("wrong scope body: %v", out)
	}
	if called {
		t.Fatal("handler called for wrong scope")
	}

	// A token is accepted before its family is revoked.
	syncAccess, syncRefresh := sessionAccessToken(t, h, token.ScopeSync)
	rec = request("Bearer " + syncAccess)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("valid token: %d %s", rec.Code, rec.Body.String())
	}
	if !called || principal.AccountID != h.userID || !principal.HasScope(token.ScopeSync) {
		t.Fatalf("principal = %+v called=%v", principal, called)
	}
	called = false

	// Revoking the refresh family immediately invalidates its access tokens.
	if status, _ := h.postForm(t, "/token/revoke", url.Values{"token": {syncRefresh}}); status != http.StatusNoContent {
		t.Fatalf("revoke: %d", status)
	}
	rec = request("Bearer " + syncAccess)
	if rec.Code != http.StatusUnauthorized || called {
		t.Fatalf("revoked token: %d %s called=%v", rec.Code, rec.Body.String(), called)
	}

	// Expired access tokens are rejected.
	freshAccess, _ := sessionAccessToken(t, h, token.ScopeSync)
	h.now = h.now.Add(15*time.Minute + 31*time.Second)
	rec = request("Bearer " + freshAccess)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expired token: %d %s", rec.Code, rec.Body.String())
	}
}

func TestRequireAccountScopeRejectsSyncMediaToken(t *testing.T) {
	h := newHarness(t)
	access, _ := sessionAccessToken(t, h, token.ScopeSync+" "+token.ScopeMedia)
	protected := h.app.RequireScope(token.ScopeAccount)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Fatal("non-account token reached account handler")
	}))
	req := httptest.NewRequest(http.MethodGet, "/account/auth-methods", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("missing account scope status: %d %s", rec.Code, rec.Body.String())
	}
}

func TestRequireAuthAcceptsAnyScope(t *testing.T) {
	h := newHarness(t)
	access, _ := sessionAccessToken(t, h, token.ScopeMedia)
	protected := h.app.RequireAuth()(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		principal, ok := auth.PrincipalFromContext(r.Context())
		if !ok || principal.AccountID != h.userID {
			t.Fatalf("principal = %+v ok=%v", principal, ok)
		}
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/account/auth-methods", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
}

func TestRequireScopeRejectsExpiredFamily(t *testing.T) {
	h := newHarnessWithConfig(t, func(cfg *config.Config) {
		cfg.RefreshIdle = time.Minute
	})
	access, _ := sessionAccessToken(t, h, token.ScopeSync)
	h.now = h.now.Add(2 * time.Minute)
	protected := h.app.RequireScope(token.ScopeSync)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		t.Fatal("expired refresh family reached protected handler")
	}))
	req := httptest.NewRequest(http.MethodPost, "/sync/push", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expired family: %d %s", rec.Code, rec.Body.String())
	}
}

func TestDefaultScopesFollowCurrentClientPolicy(t *testing.T) {
	policy := map[string][]string{"test-client": {token.ScopeSync}}
	h := newHarnessWithOptions(t, nil, auth.WithClientScopes(policy))
	access, _ := sessionAccessToken(t, h, "")
	protected := h.app.RequireScope(token.ScopeAccount)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	request := func() int {
		req := httptest.NewRequest(http.MethodGet, "/account/auth-methods", nil)
		req.Header.Set("Authorization", "Bearer "+access)
		rec := httptest.NewRecorder()
		protected.ServeHTTP(rec, req)
		return rec.Code
	}
	if code := request(); code != http.StatusForbidden {
		t.Fatalf("before policy expansion: %d", code)
	}
	policy["test-client"] = append(policy["test-client"], token.ScopeAccount)
	if code := request(); code != http.StatusNoContent {
		t.Fatalf("after policy expansion with same token: %d", code)
	}
}

func TestMissingClientScopePolicyIs500(t *testing.T) {
	policy := map[string][]string{"test-client": {token.ScopeSync}}
	h := newHarnessWithOptions(t, nil, auth.WithClientScopes(policy))
	access, _ := sessionAccessToken(t, h, "")
	delete(policy, "test-client")
	protected := h.app.RequireScope(token.ScopeSync)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		t.Fatal("handler called without effective scopes")
	}))
	req := httptest.NewRequest(http.MethodGet, "/account/auth-methods", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("missing client policy: %d %s", rec.Code, rec.Body.String())
	}
}

func TestExplicitScopesDoNotFollowClientPolicy(t *testing.T) {
	policy := map[string][]string{"test-client": {token.ScopeSync}}
	h := newHarnessWithOptions(t, nil, auth.WithClientScopes(policy))
	access, _ := sessionAccessToken(t, h, token.ScopeSync)
	policy["test-client"] = append(policy["test-client"], token.ScopeAccount)
	protected := h.app.RequireScope(token.ScopeAccount)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	req := httptest.NewRequest(http.MethodGet, "/account/auth-methods", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("explicit grant expanded: %d", rec.Code)
	}
}
