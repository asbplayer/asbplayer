package server_test

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/server"
	"github.com/asbplayer/asbplayer/server/internal/testsupport"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

func TestComposedRoutes(t *testing.T) {
	st := testsupport.NewStore(t)
	signer, err := token.LoadOrCreateSigner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	app, err := server.New(config.Config{
		PublicURL:       "http://localhost:8080",
		WebAuthnOrigins: []string{"http://localhost:5173"},
		CORSOrigins:     []string{"chrome-extension://extension-id"},
	}, st, st, signer)
	if err != nil {
		t.Fatal(err)
	}
	h := app.Handler()

	for _, path := range []string{"/healthz", "/readyz"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		var out map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if rec.Code != 200 || out["status"] != "ok" {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
	}

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/account/auth-methods", nil))
	if rec.Code != 401 {
		t.Fatalf("auth resource route not composed: %d %s", rec.Code, rec.Body.String())
	}

	// The protected sync group rejects unauthenticated requests before routing.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("POST", "/sync/push", nil))
	if rec.Code != 401 {
		t.Fatalf("protected sync group: %d %s", rec.Code, rec.Body.String())
	}
	var protectedError map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &protectedError)
	if protectedError["error"] != "invalid_token" {
		t.Fatalf("protected sync error: %v", protectedError)
	}

	// The login page on the web client origin can call passkey endpoints.
	req := httptest.NewRequest("OPTIONS", "/auth/passkey/login/start", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	req.Header.Set("Access-Control-Request-Method", "POST")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 || rec.Header().Get("Access-Control-Allow-Origin") != "http://localhost:5173" {
		t.Fatalf("CORS preflight: %d %v", rec.Code, rec.Header())
	}
	// The browser extension origin can call authenticated endpoints too.
	req = httptest.NewRequest("OPTIONS", "/account/auth-methods", nil)
	req.Header.Set("Origin", "chrome-extension://extension-id")
	req.Header.Set("Access-Control-Request-Method", "GET")
	req.Header.Set("Access-Control-Request-Headers", "authorization")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 204 || rec.Header().Get("Access-Control-Allow-Origin") != "chrome-extension://extension-id" ||
		!strings.Contains(rec.Header().Get("Access-Control-Allow-Headers"), "Authorization") {
		t.Fatalf("extension CORS preflight: %d %v", rec.Code, rec.Header())
	}
	// Unconfigured extension origins are not reflected.
	req = httptest.NewRequest("GET", "/healthz", nil)
	req.Header.Set("Origin", "chrome-extension://other-extension")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("unconfigured extension origin allowed: %v", rec.Header())
	}
}
