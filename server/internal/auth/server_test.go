package auth_test

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestTrailingJSONRejected(t *testing.T) {
	h := newHarness(t)
	access, _ := sessionAccessToken(t, h, "")
	req := httptest.NewRequest("POST", "/account/logout", bytes.NewBufferString(`{} {}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, req)
	if rec.Code != 400 {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	_ = json.NewDecoder(rec.Body).Decode(&out)
	if out["error"] != "invalid_request" {
		t.Fatalf("body: %v", out)
	}
}

func TestAccountEndpointsRequireAuth(t *testing.T) {
	h := newHarness(t)
	req := httptest.NewRequest("GET", "/account/auth-methods", nil)
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, req)
	if rec.Code != 401 {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	_ = json.NewDecoder(rec.Body).Decode(&out)
	if out["error"] != "invalid_token" {
		t.Fatalf("body: %v", out)
	}
}
