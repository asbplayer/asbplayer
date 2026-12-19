package auth_test

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/store"
)

func TestAuthorizeRejectsUnknownScope(t *testing.T) {
	h := newHarness(t)
	status, hdr, _ := h.get(t, "/auth/authorize?"+url.Values{
		"client_id":             {"test-client"},
		"redirect_uri":          {"https://client.example/callback"},
		"response_type":         {"code"},
		"scope":                 {"sync admin"},
		"state":                 {"test-state"},
		"code_challenge":        {validTestChallenge},
		"code_challenge_method": {"S256"},
	}.Encode())
	if status != http.StatusBadRequest {
		t.Fatalf("authorize unknown scope: %d %q", status, hdr.Get("Location"))
	}
}

func TestSessionCodeFlowAndRefresh(t *testing.T) {
	h := newHarness(t)

	verifierBytes := make([]byte, 32)
	for i := range verifierBytes {
		verifierBytes[i] = byte(i + 1)
	}
	verifier := base64.RawURLEncoding.EncodeToString(verifierBytes)
	ch := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(ch[:])

	authURL := "/auth/authorize?" + url.Values{
		"client_id":             {"test-client"},
		"redirect_uri":          {"https://client.example/callback"},
		"response_type":         {"code"},
		"scope":                 {"sync media"},
		"state":                 {"xyz"},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
	}.Encode()
	code, hdr, _ := h.get(t, authURL)
	if code != http.StatusFound {
		t.Fatalf("authorize: %d loc=%q", code, hdr.Get("Location"))
	}
	if !strings.Contains(hdr.Get("Location"), "/auth?auth_request_id=") {
		t.Fatalf("login redirect: %q", hdr.Get("Location"))
	}

	// Complete the login flow directly (the real login UI is the client
	// passkey page, covered in passkey_test.go).
	loginURL, _ := url.Parse(hdr.Get("Location"))
	flowID := loginURL.Query().Get("auth_request_id")
	if flowID == "" {
		t.Fatalf("no auth_request_id in login redirect: %q", hdr.Get("Location"))
	}
	authCode, redirectURI, state, err := h.store.CompleteLoginFlow(context.Background(), uuid.MustParse(flowID), h.userID, []amr.Value{amr.Password})
	if err != nil {
		t.Fatal(err)
	}
	if redirectURI != "https://client.example/callback" || state != "xyz" || authCode == "" {
		t.Fatalf("completion: code=%q redirect=%q state=%q", authCode, redirectURI, state)
	}

	// Reject the wrong verifier and accept the correct one.
	code, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://client.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {"wrong"},
	})
	if code == 200 {
		t.Fatal("bad verifier accepted")
	}
	code, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://client.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if code != 200 || tok["access_token"] == nil || tok["refresh_token"] == nil {
		t.Fatalf("token: %d %v", code, tok)
	}
	if tok["account_id"] != h.userID.String() {
		t.Fatalf("account_id=%v want %s", tok["account_id"], h.userID.String())
	}
	refresh1 := tok["refresh_token"].(string)

	// Code cannot be redeemed twice.
	code, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://client.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if code == 200 {
		t.Fatal("authorization code redeemed twice")
	}

	// Refresh rotation.
	code, tok2 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if code != 200 || tok2["refresh_token"] == nil || tok2["refresh_token"] == refresh1 {
		t.Fatalf("refresh: %d %v", code, tok2)
	}
	refresh2 := tok2["refresh_token"].(string)

	// Revoke, then refresh must fail.
	code, _ = h.postForm(t, "/token/revoke", url.Values{"token": {refresh2}})
	if code != 204 {
		t.Fatalf("revoke: %d", code)
	}
	code, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh2},
	})
	if code == 200 {
		t.Fatal("revoked refresh token accepted")
	}
}

func startSessionCode(t *testing.T, h *harness) (verifier, authCode string) {
	t.Helper()
	verifierBytes := make([]byte, 32)
	for i := range verifierBytes {
		verifierBytes[i] = byte(i + 1)
	}
	verifier = base64.RawURLEncoding.EncodeToString(verifierBytes)
	ch := sha256.Sum256([]byte(verifier))
	authURL := "/auth/authorize?" + url.Values{
		"client_id":             {"test-client"},
		"redirect_uri":          {"https://client.example/callback"},
		"response_type":         {"code"},
		"state":                 {"xyz"},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(ch[:])},
		"code_challenge_method": {"S256"},
	}.Encode()
	status, hdr, _ := h.get(t, authURL)
	if status != http.StatusFound {
		t.Fatalf("authorize: %d", status)
	}
	loc, err := url.Parse(hdr.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	flowID := loc.Query().Get("auth_request_id")
	authCode, _, _, err = h.store.CompleteLoginFlow(context.Background(), uuid.MustParse(flowID), h.userID, []amr.Value{amr.Password})
	if err != nil {
		t.Fatal(err)
	}
	return verifier, authCode
}

func TestSessionRefreshGraceRetryAndReuse(t *testing.T) {
	h := newHarness(t)
	verifier, authCode := startSessionCode(t, h)
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://client.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 200 || tok["refresh_token"] == nil || tok["scope"] != "sync media account" {
		t.Fatalf("token: %d %v", status, tok)
	}
	refresh1 := tok["refresh_token"].(string)

	status, tok2 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 200 || tok2["refresh_token"] == nil || tok2["refresh_token"] == refresh1 {
		t.Fatalf("refresh: %d %v", status, tok2)
	}
	refresh2 := tok2["refresh_token"].(string)

	// Retry of the old token inside grace supersedes the unused successor.
	status, tok3 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 200 || tok3["refresh_token"] == nil ||
		tok3["refresh_token"] == refresh1 || tok3["refresh_token"] == refresh2 {
		t.Fatalf("grace retry: %d %v", status, tok3)
	}
	refresh3 := tok3["refresh_token"].(string)

	// The superseded successor is no longer usable.
	status, out := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh2},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("superseded token accepted: %d %v", status, out)
	}

	status, tok4 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh3},
	})
	if status != 200 || tok4["refresh_token"] == nil {
		t.Fatalf("refresh after grace retry: %d %v", status, tok4)
	}
	refresh4 := tok4["refresh_token"].(string)

	// Replaying the original token after grace revokes the whole family.
	h.now = h.now.Add(61 * time.Second)
	status, out = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 401 || out["error"] != "reuse_detected" {
		t.Fatalf("reuse after grace: %d %v", status, out)
	}
	status, out = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh4},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("family not revoked: %d %v", status, out)
	}
}

func TestAuthorizeValidatesPKCEAndRejectsDynamicRedirects(t *testing.T) {
	h := newHarness(t)
	validQuery := func() url.Values {
		return url.Values{
			"client_id":             {"test-client"},
			"redirect_uri":          {"https://client.example/callback"},
			"response_type":         {"code"},
			"state":                 {"state"},
			"code_challenge":        {validTestChallenge},
			"code_challenge_method": {"S256"},
		}
	}
	status, _, _ := h.get(t, "/auth/authorize?"+func() string {
		q := validQuery()
		q.Set("code_challenge", "too-short")
		return q.Encode()
	}())
	if status != http.StatusBadRequest {
		t.Fatalf("short challenge accepted: %d", status)
	}
	status, _, _ = h.get(t, "/auth/authorize?"+func() string {
		q := validQuery()
		q.Set("code_challenge", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA!")
		return q.Encode()
	}())
	if status != http.StatusBadRequest {
		t.Fatalf("invalid challenge accepted: %d", status)
	}
	for _, redirectURI := range []string{
		"moz-extension://123e4567-e89b-12d3-a456-426614174000/",
		"https://f218d22ed76d6a04bb64bf00a3441ee8908c5e7d.extensions.allizom.org",
		"https://f218d22ed76d6a04bb64bf00a3441ee8908c5e7d.extensions.allizom.org/",
	} {
		status, _, _ := h.get(t, "/auth/authorize?"+func() string {
			q := validQuery()
			q.Set("redirect_uri", redirectURI)
			return q.Encode()
		}())
		if status != http.StatusBadRequest {
			t.Fatalf("unconfigured extension redirect %q accepted: %d", redirectURI, status)
		}
	}
}

func TestSessionRefreshPrunesOldUsedTokens(t *testing.T) {
	h := newHarnessWithConfig(t, func(cfg *config.Config) {
		cfg.RefreshRetention = time.Hour
		cfg.GraceWindow = 60 * time.Second
	})
	verifier, authCode := startSessionCode(t, h)
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://client.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 200 {
		t.Fatalf("token: %d %v", status, tok)
	}
	refresh1 := tok["refresh_token"].(string)

	status, tok = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 200 {
		t.Fatalf("first refresh: %d %v", status, tok)
	}
	refresh2 := tok["refresh_token"].(string)

	// Advance past the retention window, then rotate again.
	h.now = h.now.Add(2 * time.Hour)
	status, tok = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh2},
	})
	if status != 200 {
		t.Fatalf("second refresh: %d %v", status, tok)
	}
	refresh3 := tok["refresh_token"].(string)

	if _, err := h.store.SessionTokenByHash(context.Background(), store.HashToken(refresh1)); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("expired used token not pruned: %v", err)
	}
	if _, err := h.store.SessionTokenByHash(context.Background(), store.HashToken(refresh2)); err != nil {
		t.Fatalf("retained used token missing: %v", err)
	}
	if _, err := h.store.SessionTokenByHash(context.Background(), store.HashToken(refresh3)); err != nil {
		t.Fatalf("current token missing: %v", err)
	}

	// A pruned old token is rejected without revoking the live family.
	status, out := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("pruned token replay: %d %v", status, out)
	}
	status, tok = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh3},
	})
	if status != 200 {
		t.Fatalf("family revoked by pruned token: %d %v", status, tok)
	}
}

func TestRefreshUnknownRotateResultIs500(t *testing.T) {
	h, failing := newFailingHarness(t, nil)
	_, refresh := sessionAccessToken(t, h, "")
	failing.unknownRotateResult = true
	status, out := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh},
	})
	if status != 500 || out["error"] != "server_error" {
		t.Fatalf("unknown rotate result: %d %v", status, out)
	}
}

func TestRevokeStoreFailuresAre500(t *testing.T) {
	t.Run("token lookup fails", func(t *testing.T) {
		h, failing := newFailingHarness(t, nil)
		_, refresh := sessionAccessToken(t, h, "")
		failing.failSessionTokenByHash = true
		status, out := h.postForm(t, "/token/revoke", url.Values{"token": {refresh}})
		if status != 500 || out["error"] != "server_error" {
			t.Fatalf("revoke with failing lookup: %d %v", status, out)
		}
	})
	t.Run("family revoke fails", func(t *testing.T) {
		h, failing := newFailingHarness(t, nil)
		_, refresh := sessionAccessToken(t, h, "")
		failing.failRevokeFamily = true
		status, out := h.postForm(t, "/token/revoke", url.Values{"token": {refresh}})
		if status != 500 || out["error"] != "server_error" {
			t.Fatalf("revoke with failing family revoke: %d %v", status, out)
		}
	})
}
