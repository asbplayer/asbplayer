package auth_test

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/store"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

func TestSessionCodeFlowAndRefresh(t *testing.T) {
	h := newHarness(t)
	authn := newSoftwareAuth(t)

	start := h.startPasskey(t, true)
	status, fin := h.finishPasskey(t, true, start.ceremonyID, authn.attestation(start.challenge))
	if status != 200 {
		t.Fatalf("register finish: %d %v", status, fin)
	}
	redirectURL, _ := fin["redirect_url"].(string)
	authCode := parseCodeRedirect(t, redirectURL, start.state)

	stored, err := h.store.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil {
		t.Fatal(err)
	}

	// Reject the wrong verifier and accept the correct one.
	status, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {"wrong"},
	})
	if status == 200 {
		t.Fatal("bad verifier accepted")
	}
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {testPKCEVerifier},
	})
	if status != 200 || tok["access_token"] == nil || tok["refresh_token"] == nil {
		t.Fatalf("token: %d %v", status, tok)
	}
	if tok["account_id"] != stored.AccountID.String() {
		t.Fatalf("account_id=%v want %s", tok["account_id"], stored.AccountID.String())
	}
	if tok["scope"] != "sync media account" {
		t.Fatalf("default scope = %v", tok["scope"])
	}
	amr, _ := tok["amr"].([]any)
	if len(amr) != 1 || amr[0] != "webauthn" {
		t.Fatalf("amr = %v", tok["amr"])
	}
	refresh1 := tok["refresh_token"].(string)

	// Code cannot be redeemed twice.
	status, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {testPKCEVerifier},
	})
	if status == 200 {
		t.Fatal("authorization code redeemed twice")
	}

	// Refresh rotation.
	status, tok2 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	})
	if status != 200 || tok2["refresh_token"] == nil || tok2["refresh_token"] == refresh1 {
		t.Fatalf("refresh: %d %v", status, tok2)
	}
	refresh2 := tok2["refresh_token"].(string)

	// Revoke, then refresh must fail.
	status, _ = h.postForm(t, "/token/revoke", url.Values{"token": {refresh2}})
	if status != 204 {
		t.Fatalf("revoke: %d", status)
	}
	status, _ = h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh2},
	})
	if status == 200 {
		t.Fatal("revoked refresh token accepted")
	}
}

func startSessionCode(t *testing.T, h *harness) (verifier, authCode string) {
	t.Helper()
	return h.createCompletedAttemptCode(t, "")
}

func TestSessionCodeRejectsWrongRedirectAndExpiredCode(t *testing.T) {
	h := newHarness(t)
	verifier, authCode := h.createCompletedAttemptCode(t, "")

	status, out := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {"https://other.example/callback"}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("wrong redirect_uri: %d %v", status, out)
	}
	status, out = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"other-client"},
		"code_verifier": {verifier},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("wrong client_id: %d %v", status, out)
	}
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 200 {
		t.Fatalf("valid exchange after rejected attempts: %d %v", status, tok)
	}

	_, expiredCode := h.createCompletedAttemptCode(t, "")
	h.now = h.now.Add(6 * time.Minute)
	status, out = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {expiredCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {verifier},
	})
	if status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("expired code: %d %v", status, out)
	}
}

func TestPruningExpiredAttemptsPreservesValidSessionCode(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()
	code, err := store.NewLoginCode()
	if err != nil {
		t.Fatal(err)
	}
	hash := store.HashToken(code)
	nowMs := h.now.UnixMilli()
	expiredAt := h.now.Add(-time.Minute).UnixMilli()
	codeExpiresAt := h.now.Add(5 * time.Minute).UnixMilli()
	scopes := []string{token.ScopeSync, token.ScopeMedia, token.ScopeAccount}
	if err := h.store.CreateLoginAttempt(ctx, store.LoginAttempt{
		ID: uuid.Must(uuid.NewV7()), Method: store.MethodPasskey,
		RedirectURI: clientRedirectURI, AppState: "server-state", CodeChallenge: validTestChallenge,
		Scopes: scopes, ScopeMode: store.ScopeModeDefault,
		ExpiresAt: expiredAt, CreatedAt: expiredAt, AuthConsumedAt: &expiredAt,
		AccountID: h.userID, AMR: []amr.Value{amr.WebAuthn}, CodeHash: &hash, CodeExpiresAt: &codeExpiresAt,
		WebAuthnOperation: "login", WebAuthnCeremonyPayload: "{}",
	}); err != nil {
		t.Fatal(err)
	}
	if err := h.store.CreateLoginAttempt(ctx, store.LoginAttempt{
		ID: uuid.Must(uuid.NewV7()), Method: store.MethodPasskey,
		RedirectURI: clientRedirectURI, AppState: "server-state", CodeChallenge: validTestChallenge,
		Scopes: scopes, ScopeMode: store.ScopeModeDefault,
		ExpiresAt: h.now.Add(10 * time.Minute).UnixMilli(), CreatedAt: nowMs,
		WebAuthnOperation: "login", WebAuthnCeremonyPayload: "{}",
	}); err != nil {
		t.Fatal(err)
	}
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {code},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {testPKCEVerifier},
	})
	if status != 200 || tok["access_token"] == nil {
		t.Fatalf("code from expired attempt was pruned: %d %v", status, tok)
	}
}

func TestSessionRefreshGraceRetryAndReuse(t *testing.T) {
	h := newHarness(t)
	verifier, authCode := startSessionCode(t, h)
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {authCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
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

func TestLoginStartValidatesPKCEAndRejectsDynamicRedirects(t *testing.T) {
	h := newHarness(t)
	status, _ := h.postJSON(t, "/auth/passkey/login/start", passkeyStartBody(clientRedirectURI, "too-short"))
	if status != http.StatusBadRequest {
		t.Fatalf("short challenge accepted: %d", status)
	}
	status, _ = h.postJSON(
		t, "/auth/passkey/login/start",
		passkeyStartBody(clientRedirectURI, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA!"),
	)
	if status != http.StatusBadRequest {
		t.Fatalf("invalid challenge accepted: %d", status)
	}
	for _, redirectURI := range []string{
		"moz-extension://123e4567-e89b-12d3-a456-426614174000/",
		"https://f218d22ed76d6a04bb64bf00a3441ee8908c5e7d.extensions.allizom.org",
		"https://f218d22ed76d6a04bb64bf00a3441ee8908c5e7d.extensions.allizom.org/",
	} {
		status, _ := h.postJSON(t, "/auth/passkey/login/start", passkeyStartBody(redirectURI, validTestChallenge))
		if status != http.StatusBadRequest {
			t.Fatalf("unconfigured extension redirect %q accepted: %d", redirectURI, status)
		}
		status, _ = h.postJSON(t, "/auth/passkey/register/start", passkeyStartBody(redirectURI, validTestChallenge))
		if status != http.StatusBadRequest {
			t.Fatalf("unconfigured registration redirect %q accepted: %d", redirectURI, status)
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
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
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
