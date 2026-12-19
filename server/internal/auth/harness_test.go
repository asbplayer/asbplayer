package auth_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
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
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/testsupport"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

const clientRedirectURI = "https://client.example/callback"

// testPKCEVerifier is the verifier whose S256 challenge the start requests
// register, so tests that complete a login attempt can present it.
const testPKCEVerifier = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

var validTestChallenge = func() string {
	sum := sha256.Sum256([]byte(testPKCEVerifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}()

// harness hides backend selection, signing material, config, and HTTP server
// wiring so tests only exercise the auth scenarios.
type harness struct {
	handler http.Handler
	srv     *httptest.Server
	app     *auth.App
	store   auth.Backend
	userID  uuid.UUID
	now     time.Time
}

func jsonBody(t *testing.T, v any) []byte {
	t.Helper()
	body, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func passkeyStartBody(redirectURI, challenge string) []byte {
	body, err := json.Marshal(map[string]string{
		"redirect_uri": redirectURI, "code_challenge": challenge,
	})
	if err != nil {
		panic(err)
	}
	return body
}

func passkeyFinishBody(ceremonyID string, credential []byte) []byte {
	body, err := json.Marshal(map[string]any{
		"ceremony_id": ceremonyID, "credential": json.RawMessage(credential),
	})
	if err != nil {
		panic(err)
	}
	return body
}

type passkeyStart struct {
	ceremonyID string
	challenge  string
	state      string
}

func (h *harness) startPasskey(t *testing.T, register bool) passkeyStart {
	t.Helper()
	path := "/auth/passkey/login/start"
	if register {
		path = "/auth/passkey/register/start"
	}
	status, resp := h.postJSON(t, path, passkeyStartBody(clientRedirectURI, validTestChallenge))
	if status != 200 {
		t.Fatalf("passkey start %s: %d %v", path, status, resp)
	}
	options, ok := resp["options"].(map[string]any)
	if !ok {
		t.Fatalf("passkey start missing options: %v", resp)
	}
	opts := unwrapOptions(t, options)
	challenge, _ := opts["challenge"].(string)
	ceremonyID, _ := resp["ceremony_id"].(string)
	state, _ := resp["state"].(string)
	if challenge == "" || ceremonyID == "" || state == "" {
		t.Fatalf("passkey start response: %v", resp)
	}
	return passkeyStart{ceremonyID: ceremonyID, challenge: challenge, state: state}
}

func (h *harness) finishPasskey(t *testing.T, register bool, ceremonyID string, credential []byte) (int, map[string]any) {
	t.Helper()
	path := "/auth/passkey/login/finish"
	if register {
		path = "/auth/passkey/register/finish"
	}
	return h.postJSON(t, path, passkeyFinishBody(ceremonyID, credential))
}

func parseCodeRedirect(t *testing.T, raw, wantState string) string {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse redirect %q: %v", raw, err)
	}
	code := u.Query().Get("code")
	if code == "" || u.Query().Get("state") != wantState {
		t.Fatalf("redirect %q, want state %q", raw, wantState)
	}
	return code
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	return newHarnessWithConfig(t, nil)
}

func newHarnessWithConfig(t *testing.T, configure func(*config.Config)) *harness {
	t.Helper()
	return newHarnessWithOptions(t, configure)
}

func newHarnessWithOptions(t *testing.T, configure func(*config.Config), extraOpts ...auth.Option) *harness {
	t.Helper()
	return newHarnessWithStore(t, configure, nil, extraOpts...)
}

func newHarnessWithStore(t *testing.T, configure func(*config.Config), wrapStore func(auth.Backend) auth.Backend, extraOpts ...auth.Option) *harness {
	t.Helper()
	dir := t.TempDir()
	st := testsupport.NewStore(t)
	var backend auth.Backend = st
	if wrapStore != nil {
		backend = wrapStore(backend)
	}
	signer, err := token.LoadOrCreateSigner(dir)
	if err != nil {
		t.Fatal(err)
	}
	h := &harness{store: backend, userID: uuid.Must(uuid.NewV7()), now: time.Now()}
	cfg := config.Config{
		PublicURL:           "http://localhost:8080",
		ListenAddr:          ":0",
		WebAuthnRPID:        "localhost",
		WebAuthnOrigins:     []string{"http://localhost:8080"},
		AccessTTL:           15 * time.Minute,
		RefreshIdle:         180 * 24 * time.Hour,
		GraceWindow:         60 * time.Second,
		RefreshRetention:    24 * time.Hour,
		SessionClientID:     "test-client",
		SessionRedirectURIs: []string{clientRedirectURI},
		ClientLoginURL:      "http://localhost:8080/auth",
	}
	if configure != nil {
		configure(&cfg)
	}
	opts := append([]auth.Option{auth.WithClock(func() time.Time { return h.now })}, extraOpts...)
	app, err := auth.New(cfg, backend, signer, opts...)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	app.Register(mux)
	h.app = app
	h.handler = mux
	h.srv = httptest.NewServer(h.handler)
	t.Cleanup(h.srv.Close)
	return h
}

func (h *harness) client() *http.Client {
	return &http.Client{CheckRedirect: func(req *http.Request, via []*http.Request) error {
		return http.ErrUseLastResponse
	}}
}

func (h *harness) get(t *testing.T, path string) (int, http.Header, []byte) {
	t.Helper()
	resp, err := h.client().Get(h.srv.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, resp.Header, body
}

func (h *harness) postJSON(t *testing.T, path string, body []byte) (int, map[string]any) {
	t.Helper()
	resp, err := h.client().Post(h.srv.URL+path, "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp.StatusCode, out
}

func (h *harness) postForm(t *testing.T, path string, form url.Values) (int, map[string]any) {
	t.Helper()
	resp, err := h.client().PostForm(h.srv.URL+path, form)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	if out == nil {
		out = map[string]any{"raw": string(raw)}
	}
	return resp.StatusCode, out
}

// createCompletedAttemptCode inserts a completed passkey login attempt so
// tests that need an account session can redeem its code through /token.
func (h *harness) createCompletedAttemptCode(t *testing.T, scope string) (verifier, code string) {
	t.Helper()
	verifier = testPKCEVerifier
	code, err := store.NewLoginCode()
	if err != nil {
		t.Fatal(err)
	}
	codeHash := store.HashToken(code)
	nowMs := h.now.UnixMilli()
	codeExpiresAt := h.now.Add(5 * time.Minute).UnixMilli()
	attempt := store.LoginAttempt{
		ID: uuid.Must(uuid.NewV7()), Method: store.MethodPasskey,
		RedirectURI: clientRedirectURI, AppState: "server-state", CodeChallenge: validTestChallenge,
		ExpiresAt: h.now.Add(10 * time.Minute).UnixMilli(), CreatedAt: nowMs,
		AuthConsumedAt: &nowMs, AccountID: h.userID, AMR: []amr.Value{amr.WebAuthn},
		CodeHash: &codeHash, CodeExpiresAt: &codeExpiresAt,
		WebAuthnOperation: "login", WebAuthnCeremonyPayload: "{}",
	}
	if scope == "" {
		attempt.Scopes = []string{token.ScopeSync, token.ScopeMedia, token.ScopeAccount}
		attempt.ScopeMode = store.ScopeModeDefault
	} else {
		attempt.Scopes = strings.Fields(scope)
		attempt.ScopeMode = store.ScopeModeExplicit
	}
	if err := h.store.CreateLoginAttempt(t.Context(), attempt); err != nil {
		t.Fatal(err)
	}
	return verifier, code
}
