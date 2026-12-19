package auth_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func excludedCredential(options map[string]any, credentialID string) bool {
	exclusions, _ := options["excludeCredentials"].([]any)
	for _, exclusion := range exclusions {
		entry, _ := exclusion.(map[string]any)
		if id, _ := entry["id"].(string); id == credentialID {
			return true
		}
	}
	return false
}

func authRequest(t *testing.T, h *harness, method, path, access string, body []byte) (int, []byte) {
	t.Helper()
	var reader *bytes.Reader
	if body == nil {
		reader = bytes.NewReader(nil)
	} else {
		reader = bytes.NewReader(body)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if access != "" {
		req.Header.Set("Authorization", "Bearer "+access)
	}
	rec := httptest.NewRecorder()
	h.handler.ServeHTTP(rec, req)
	return rec.Code, rec.Body.Bytes()
}

func registerPasskeyAccount(t *testing.T, h *harness, authn *softwareAuth) (accountID uuid.UUID, methodID uuid.UUID) {
	t.Helper()
	flowID := h.startLoginFlow(t)
	code, begin := h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin: %d %v", code, begin)
	}
	options := beginOptions(t, begin, "register_options")
	challenge, _ := options["challenge"].(string)
	ceremonyID, _ := begin["ceremony_id"].(string)
	code, fin := h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.attestation(challenge))
	if code != 200 {
		t.Fatalf("register finish: %d %v", code, fin)
	}
	accountIDText, _ := fin["account_id"].(string)
	accountID, err := uuid.Parse(accountIDText)
	if err != nil {
		t.Fatalf("account_id %q: %v", accountIDText, err)
	}
	stored, err := h.store.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil {
		t.Fatal(err)
	}
	return accountID, stored.MethodID
}

func TestAccountAuthMethodsListLinkUnlink(t *testing.T) {
	h := newHarness(t)
	first := newSoftwareAuth(t)
	accountID, firstMethodID := registerPasskeyAccount(t, h, first)
	h.userID = accountID
	access, _ := sessionAccessToken(t, h, "")

	code, body := authRequest(t, h, http.MethodGet, "/account/auth-methods", access, nil)
	if code != 200 {
		t.Fatalf("list: %d %s", code, body)
	}
	var list struct {
		AuthMethods []map[string]any `json:"auth_methods"`
	}
	if err := json.Unmarshal(body, &list); err != nil {
		t.Fatal(err)
	}
	if len(list.AuthMethods) != 1 || list.AuthMethods[0]["id"] != firstMethodID.String() || list.AuthMethods[0]["kind"] != "passkey" {
		t.Fatalf("list body: %s", body)
	}

	// The last auth method cannot be unlinked.
	code, body = authRequest(t, h, http.MethodDelete, "/account/auth-methods/"+firstMethodID.String(), access, nil)
	if code != 409 {
		t.Fatalf("delete last: %d %s", code, body)
	}
	var errBody map[string]string
	_ = json.Unmarshal(body, &errBody)
	if errBody["error"] != "last_auth_method" {
		t.Fatalf("delete last body: %s", body)
	}

	// Link a second passkey.
	code, body = authRequest(t, h, http.MethodPost, "/account/auth-methods/passkey/begin", access, nil)
	if code != 200 {
		t.Fatalf("link begin: %d %s", code, body)
	}
	var begin struct {
		CeremonyID      string         `json:"ceremony_id"`
		RegisterOptions map[string]any `json:"register_options"`
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	options := unwrapOptions(t, begin.RegisterOptions)
	challenge, _ := options["challenge"].(string)
	if begin.CeremonyID == "" || challenge == "" {
		t.Fatalf("link begin body: %s", body)
	}
	second := newSoftwareAuth(t)
	attestation := second.attestation(challenge)
	code, body = authRequest(
		t, h, http.MethodPost,
		"/account/auth-methods/passkey/finish?ceremony_id="+url.QueryEscape(begin.CeremonyID),
		access, attestation,
	)
	if code != 200 {
		t.Fatalf("link finish: %d %s", code, body)
	}
	var linked struct {
		ID   string `json:"id"`
		Kind string `json:"kind"`
	}
	if err := json.Unmarshal(body, &linked); err != nil {
		t.Fatal(err)
	}
	if linked.ID == "" || linked.ID == firstMethodID.String() || linked.Kind != "passkey" {
		t.Fatalf("linked body: %s", body)
	}

	code, body = authRequest(t, h, http.MethodPost, "/account/auth-methods/passkey/begin", access, nil)
	if code != 200 {
		t.Fatalf("duplicate link begin: %d %s", code, body)
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	duplicateOptions := unwrapOptions(t, begin.RegisterOptions)
	duplicateChallenge, _ := duplicateOptions["challenge"].(string)
	if !excludedCredential(duplicateOptions, b64u(second.credID)) {
		replacement := newSoftwareAuth(t)
		code, body = authRequest(
			t, h, http.MethodPost,
			"/account/auth-methods/passkey/finish?ceremony_id="+url.QueryEscape(begin.CeremonyID),
			access, replacement.attestation(duplicateChallenge),
		)
		if code != 200 {
			t.Fatalf("simulated new passkey credential: %d %s", code, body)
		}
	}
	code, body = authRequest(t, h, http.MethodGet, "/account/auth-methods", access, nil)
	if code != 200 {
		t.Fatalf("list after duplicate link: %d %s", code, body)
	}
	var afterDuplicate struct {
		AuthMethods []map[string]any `json:"auth_methods"`
	}
	if err := json.Unmarshal(body, &afterDuplicate); err != nil {
		t.Fatal(err)
	}
	if len(afterDuplicate.AuthMethods) != 2 {
		t.Fatalf("duplicate passkey link persisted extra credential: %s", body)
	}

	// Direct duplicate credential IDs are rejected by the store guard.
	code, body = authRequest(t, h, http.MethodPost, "/account/auth-methods/passkey/begin", access, nil)
	if code != 200 {
		t.Fatalf("direct duplicate begin: %d %s", code, body)
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	directChallenge, _ := unwrapOptions(t, begin.RegisterOptions)["challenge"].(string)
	code, body = authRequest(
		t, h, http.MethodPost,
		"/account/auth-methods/passkey/finish?ceremony_id="+url.QueryEscape(begin.CeremonyID),
		access, second.attestation(directChallenge),
	)
	if code != 409 {
		t.Fatalf("direct duplicate passkey link: %d %s", code, body)
	}

	// Unlink the newly linked passkey, then the last one is protected again.
	code, body = authRequest(t, h, http.MethodDelete, "/account/auth-methods/"+linked.ID, access, nil)
	if code != 204 {
		t.Fatalf("unlink second: %d %s", code, body)
	}
	code, body = authRequest(t, h, http.MethodDelete, "/account/auth-methods/"+uuid.Must(uuid.NewV7()).String(), access, nil)
	if code != 404 {
		t.Fatalf("unlink unknown: %d %s", code, body)
	}
	if _, err := h.store.PasskeyCredentialByID(context.Background(), b64u(second.credID)); err == nil {
		t.Fatal("unlinked passkey credential still exists")
	}
	if _, err := h.store.PasskeyCredentialByID(context.Background(), b64u(first.credID)); err != nil {
		t.Fatal("first passkey credential was removed")
	}
}

func TestAccountLogoutAndLogoutEverywhere(t *testing.T) {
	h := newHarness(t)
	access1, refresh1 := sessionAccessToken(t, h, "")
	_, refresh2 := sessionAccessToken(t, h, "")

	code, body := authRequest(t, h, http.MethodPost, "/account/logout", access1, []byte(`{}`))
	if code != 204 {
		t.Fatalf("logout: %d %s", code, body)
	}
	if status, out := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh1},
	}); status != 401 || out["error"] != "invalid_grant" {
		t.Fatalf("logged-out refresh token accepted: %d %v", status, out)
	}
	status, tok2 := h.postForm(t, "/token", url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {refresh2},
	})
	if status != 200 || tok2["refresh_token"] == nil {
		t.Fatalf("other session revoked by logout: %d %v", status, tok2)
	}
	refresh2b := tok2["refresh_token"].(string)

	access3, refresh3 := sessionAccessToken(t, h, "")
	code, body = authRequest(t, h, http.MethodDelete, "/account/sessions", access3, nil)
	if code != 204 {
		t.Fatalf("logout everywhere: %d %s", code, body)
	}
	for _, refresh := range []string{refresh2b, refresh3} {
		if status, out := h.postForm(t, "/token", url.Values{
			"grant_type": {"refresh_token"}, "refresh_token": {refresh},
		}); status != 401 || out["error"] != "invalid_grant" {
			t.Fatalf("refresh token accepted after logout everywhere: %d %v", status, out)
		}
	}
}

func TestAccountIsolation(t *testing.T) {
	h := newHarness(t)
	first, firstMethod := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = first
	firstAccess, _ := sessionAccessToken(t, h, "")

	second, secondMethod := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = second
	secondAccess, _ := sessionAccessToken(t, h, "")

	code, body := authRequest(t, h, http.MethodGet, "/account/auth-methods", firstAccess, nil)
	if code != 200 || strings.Contains(string(body), secondMethod.String()) ||
		!strings.Contains(string(body), firstMethod.String()) {
		t.Fatalf("first account list: %d %s", code, body)
	}
	code, body = authRequest(t, h, http.MethodDelete, "/account/auth-methods/"+secondMethod.String(), firstAccess, nil)
	if code != http.StatusNotFound {
		t.Fatalf("cross-account delete: %d %s", code, body)
	}
	code, body = authRequest(t, h, http.MethodGet, "/account/auth-methods", secondAccess, nil)
	if code != 200 || !strings.Contains(string(body), secondMethod.String()) {
		t.Fatalf("second method removed by another account: %d %s", code, body)
	}
}

func TestAccountBodyLimitAndMalformedJSON(t *testing.T) {
	h := newHarness(t)
	access, _ := sessionAccessToken(t, h, "")
	for _, tc := range []struct {
		name string
		body string
		want int
	}{
		{name: "malformed JSON", body: `{`, want: http.StatusBadRequest},
		{name: "oversized", body: `{"x":"` + strings.Repeat("a", 16<<10) + `"}`, want: http.StatusRequestEntityTooLarge},
	} {
		req := httptest.NewRequest(http.MethodPost, "/account/logout", strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+access)
		rec := httptest.NewRecorder()
		h.handler.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Fatalf("%s: %d %s", tc.name, rec.Code, rec.Body.String())
		}
		var out map[string]string
		_ = json.Unmarshal(rec.Body.Bytes(), &out)
		if out["error"] != "invalid_request" {
			t.Fatalf("%s response: %v", tc.name, out)
		}
	}
}
