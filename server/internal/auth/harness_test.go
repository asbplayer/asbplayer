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
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/auth"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/testsupport"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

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

// testPKCEVerifier is the verifier whose S256 challenge startLoginFlow
// registers, so tests that complete a login flow can present it.
const testPKCEVerifier = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

var validTestChallenge = func() string {
	sum := sha256.Sum256([]byte(testPKCEVerifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}()

func passkeyBeginPath(flowID string) string {
	q := url.Values{"auth_request_id": {flowID}, "flow_verifier": {testPKCEVerifier}}
	return "/auth/passkey/begin?" + q.Encode()
}

func oidcStartValues(flowID, provider, verifier string) url.Values {
	return url.Values{
		"auth_request_id": {flowID},
		"provider":        {provider},
		"flow_verifier":   {verifier},
	}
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
		SessionRedirectURIs: []string{"https://client.example/callback"},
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

// startLoginFlow creates a session login flow through the public authorize
// endpoint and returns its authRequestID.
func (h *harness) startLoginFlow(t *testing.T) string {
	t.Helper()
	q := url.Values{
		"client_id":             {"test-client"},
		"redirect_uri":          {"https://client.example/callback"},
		"response_type":         {"code"},
		"scope":                 {"sync"},
		"state":                 {"test-state"},
		"code_challenge":        {validTestChallenge},
		"code_challenge_method": {"S256"},
	}
	status, hdr, _ := h.get(t, "/auth/authorize?"+q.Encode())
	if status != http.StatusFound {
		t.Fatalf("authorize: %d", status)
	}
	loc, err := url.Parse(hdr.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	id := loc.Query().Get("auth_request_id")
	if id == "" {
		t.Fatalf("no auth_request_id in %q", hdr.Get("Location"))
	}
	return id
}
