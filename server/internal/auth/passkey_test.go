package auth_test

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/fxamacker/cbor/v2"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/auth"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/store"
)

func b64u(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

type softwareAuth struct {
	key    *ecdsa.PrivateKey
	credID []byte
}

func newSoftwareAuth(t *testing.T) *softwareAuth {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	credID := make([]byte, 32)
	if _, err := rand.Read(credID); err != nil {
		t.Fatal(err)
	}
	return &softwareAuth{key: key, credID: credID}
}

func pad32(b []byte) []byte {
	out := make([]byte, 32)
	copy(out[32-len(b):], b)
	return out
}

func (a *softwareAuth) cosePubKey() []byte {
	m := map[any]any{
		int64(1):  int64(2),  // kty EC2
		int64(3):  int64(-7), // alg ES256
		int64(-1): int64(1),  // crv P-256
		int64(-2): a.key.PublicKey.X.Bytes(),
		int64(-3): a.key.PublicKey.Y.Bytes(),
	}
	// COSE coordinates must be fixed-width 32 bytes.
	m[int64(-2)] = pad32(a.key.PublicKey.X.Bytes())
	m[int64(-3)] = pad32(a.key.PublicKey.Y.Bytes())
	b, err := cbor.Marshal(m)
	if err != nil {
		panic(err)
	}
	return b
}

func clientData(typ, challenge string) []byte {
	b, _ := json.Marshal(map[string]any{
		"type": typ, "challenge": challenge,
		"origin": "http://localhost:8080", "crossOrigin": false,
	})
	return b
}

func (a *softwareAuth) attestation(challenge string) []byte {
	rpHash := sha256.Sum256([]byte("localhost"))
	var authData bytes.Buffer
	authData.Write(rpHash[:])
	authData.WriteByte(0x45) // UP | UV | AT
	authData.Write([]byte{0, 0, 0, 0})
	authData.Write(make([]byte, 16)) // AAGUID
	_ = binary.Write(&authData, binary.BigEndian, uint16(len(a.credID)))
	authData.Write(a.credID)
	authData.Write(a.cosePubKey())
	attObj, err := cbor.Marshal(map[string]any{
		"fmt": "none", "attStmt": map[string]any{}, "authData": authData.Bytes(),
	})
	if err != nil {
		panic(err)
	}
	cred, _ := json.Marshal(map[string]any{
		"id": b64u(a.credID), "rawId": b64u(a.credID), "type": "public-key",
		"transports": []string{"internal"},
		"response": map[string]any{
			"attestationObject": b64u(attObj),
			"clientDataJSON":    b64u(clientData("webauthn.create", challenge)),
		},
	})
	return cred
}

func (a *softwareAuth) assertion(challenge string, userHandle []byte, signCount uint32) []byte {
	rpHash := sha256.Sum256([]byte("localhost"))
	var authData bytes.Buffer
	authData.Write(rpHash[:])
	authData.WriteByte(0x05) // UP | UV
	_ = binary.Write(&authData, binary.BigEndian, signCount)
	cd := clientData("webauthn.get", challenge)
	cdHash := sha256.Sum256(cd)
	signed := append(authData.Bytes(), cdHash[:]...)
	digest := sha256.Sum256(signed)
	r, s, err := ecdsa.Sign(rand.Reader, a.key, digest[:])
	if err != nil {
		panic(err)
	}
	sig, err := asn1.Marshal(struct{ R, S *big.Int }{r, s})
	if err != nil {
		panic(err)
	}
	cred, _ := json.Marshal(map[string]any{
		"id": b64u(a.credID), "rawId": b64u(a.credID), "type": "public-key",
		"response": map[string]any{
			"authenticatorData": b64u(authData.Bytes()),
			"clientDataJSON":    b64u(cd),
			"signature":         b64u(sig),
			"userHandle":        b64u(userHandle),
		},
	})
	return cred
}

func unwrapOptions(t *testing.T, opts map[string]any) map[string]any {
	t.Helper()
	if pk, ok := opts["publicKey"].(map[string]any); ok {
		return pk
	}
	return opts
}

func TestPasskeyRegisterAndLogin(t *testing.T) {
	h := newHarness(t)
	st := h.store
	authn := newSoftwareAuth(t)

	// Register through the registration endpoints.
	start := h.startPasskey(t, true)
	code, fin := h.finishPasskey(t, true, start.ceremonyID, authn.attestation(start.challenge))
	if code != 200 {
		t.Fatalf("register finish: %d %v", code, fin)
	}
	redirectURL, _ := fin["redirect_url"].(string)
	registerCode := parseCodeRedirect(t, redirectURL, start.state)
	status, tok := h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {registerCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {testPKCEVerifier},
	})
	if status != 200 {
		t.Fatalf("register code exchange: %d %v", status, tok)
	}
	accountID, _ := tok["account_id"].(string)
	uid, err := uuid.Parse(accountID)
	if err != nil {
		t.Fatalf("account_id %q: %v", accountID, err)
	}

	// Stored credential is linked to the account.
	stored, err := st.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil || stored.AccountID != uid {
		t.Fatalf("stored credential: %+v err=%v", stored, err)
	}

	// Login through the login endpoints.
	start = h.startPasskey(t, false)
	code, fin = h.finishPasskey(t, false, start.ceremonyID, authn.assertion(start.challenge, uid[:], 1))
	if code != 200 {
		t.Fatalf("login finish: %d %v", code, fin)
	}
	redirectURL, _ = fin["redirect_url"].(string)
	loginCode := parseCodeRedirect(t, redirectURL, start.state)
	status, tok = h.postForm(t, "/token", url.Values{
		"grant_type": {"authorization_code"}, "code": {loginCode},
		"redirect_uri": {clientRedirectURI}, "client_id": {"test-client"},
		"code_verifier": {testPKCEVerifier},
	})
	if status != 200 || tok["account_id"] != accountID {
		t.Fatalf("login code exchange: %d %v", status, tok)
	}
	updated, err := st.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil || updated.SignCount != 1 {
		t.Fatalf("sign count not updated: %+v err=%v", updated, err)
	}

	// Unknown credential assertion fails.
	start = h.startPasskey(t, false)
	unknown := newSoftwareAuth(t)
	code, body := h.finishPasskey(t, false, start.ceremonyID, unknown.assertion(start.challenge, uid[:], 0))
	if code != 401 || body["error"] != "access_denied" {
		t.Fatalf("unknown credential login: %d %v", code, body)
	}

	// A failed finish consumes the ceremony: retrying it must fail.
	start = h.startPasskey(t, false)
	code, body = h.finishPasskey(t, false, start.ceremonyID, []byte(`{"id":"bogus"}`))
	if code != 401 || body["error"] != "access_denied" {
		t.Fatalf("bogus login finish: %d %v", code, body)
	}
	code, _ = h.finishPasskey(t, false, start.ceremonyID, authn.assertion(start.challenge, uid[:], 5))
	if code != 400 {
		t.Fatalf("consumed ceremony accepted: %d", code)
	}

	// Second login with a fresh ceremony and higher sign count succeeds.
	start = h.startPasskey(t, false)
	code, fin = h.finishPasskey(t, false, start.ceremonyID, authn.assertion(start.challenge, uid[:], 2))
	if code != 200 {
		t.Fatalf("second login finish: %d %v", code, fin)
	}
	redirectURL, _ = fin["redirect_url"].(string)
	parseCodeRedirect(t, redirectURL, start.state)

	// Login and registration ceremonies are not interchangeable.
	start = h.startPasskey(t, true)
	code, body = h.finishPasskey(t, false, start.ceremonyID, authn.assertion(start.challenge, uid[:], 3))
	if code != 400 || body["error"] != "invalid_request" {
		t.Fatalf("register ceremony finished as login: %d %v", code, body)
	}
}

func TestPasskeyStartRejectsMalformedRequests(t *testing.T) {
	h := newHarness(t)
	for _, path := range []string{"/auth/passkey/login/start", "/auth/passkey/register/start"} {
		code, _ := h.postJSON(t, path, nil)
		if code != 400 {
			t.Fatalf("%s without body: %d", path, code)
		}
		code, _ = h.postJSON(t, path, []byte(`{`))
		if code != 400 {
			t.Fatalf("%s with malformed JSON: %d", path, code)
		}
	}
	login := h.startPasskey(t, false)
	register := h.startPasskey(t, true)
	if login.state == register.state {
		t.Fatal("login and registration attempts share app state")
	}
}

var errForcedStoreFailure = errors.New("forced store failure")

type failingPasskeyStore struct {
	auth.Backend
	failListCredentials                    bool
	failPasskeyCredentialByID              bool
	failCreateLoginAttempt                 bool
	failConsumeOIDCLoginAttempt            bool
	failCompleteOIDCLoginAttempt           bool
	failConsumePasskeyLoginAttempt         bool
	failCompletePasskeyLoginAttempt        bool
	failCompletePasskeyRegistrationAttempt bool
	failConsumePasskeyLinkAttempt          bool
	failCompletePasskeyLinkAttempt         bool
	failSessionTokenByHash                 bool
	failRevokeFamily                       bool
	unknownRotateResult                    bool
}

func newFailingHarness(t *testing.T, configure func(*config.Config)) (*harness, *failingPasskeyStore) {
	t.Helper()
	failing := &failingPasskeyStore{}
	h := newHarnessWithStore(t, configure, func(backend auth.Backend) auth.Backend {
		failing.Backend = backend
		return failing
	})
	return h, failing
}

func (s *failingPasskeyStore) PasskeyCredentials(ctx context.Context, accountID uuid.UUID) ([]store.StoredCredential, error) {
	if s.failListCredentials {
		return nil, errForcedStoreFailure
	}
	return s.Backend.PasskeyCredentials(ctx, accountID)
}

func (s *failingPasskeyStore) PasskeyCredentialByID(ctx context.Context, credentialID string) (store.StoredCredential, error) {
	if s.failPasskeyCredentialByID {
		return store.StoredCredential{}, errForcedStoreFailure
	}
	return s.Backend.PasskeyCredentialByID(ctx, credentialID)
}

func (s *failingPasskeyStore) CreateLoginAttempt(ctx context.Context, attempt store.LoginAttempt) error {
	if s.failCreateLoginAttempt {
		return errForcedStoreFailure
	}
	return s.Backend.CreateLoginAttempt(ctx, attempt)
}

func (s *failingPasskeyStore) ConsumeOIDCLoginAttempt(ctx context.Context, state string, nowMs int64) (store.LoginAttempt, error) {
	if s.failConsumeOIDCLoginAttempt {
		return store.LoginAttempt{}, errForcedStoreFailure
	}
	return s.Backend.ConsumeOIDCLoginAttempt(ctx, state, nowMs)
}

func (s *failingPasskeyStore) CompleteOIDCLoginAttempt(ctx context.Context, attemptID, newAccountID, methodID uuid.UUID, kind, issuer, sub, codeHash string, codeExpiresAt, nowMs int64) (uuid.UUID, error) {
	if s.failCompleteOIDCLoginAttempt {
		return uuid.Nil, errForcedStoreFailure
	}
	return s.Backend.CompleteOIDCLoginAttempt(ctx, attemptID, newAccountID, methodID, kind, issuer, sub, codeHash, codeExpiresAt, nowMs)
}

func (s *failingPasskeyStore) ConsumePasskeyLoginAttempt(ctx context.Context, id uuid.UUID, operation string, nowMs int64) (store.LoginAttempt, error) {
	if s.failConsumePasskeyLoginAttempt {
		return store.LoginAttempt{}, errForcedStoreFailure
	}
	return s.Backend.ConsumePasskeyLoginAttempt(ctx, id, operation, nowMs)
}

func (s *failingPasskeyStore) CompletePasskeyLoginAttempt(ctx context.Context, attemptID, accountID uuid.UUID, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64, codeHash string, codeExpiresAt int64) error {
	if s.failCompletePasskeyLoginAttempt {
		return errForcedStoreFailure
	}
	return s.Backend.CompletePasskeyLoginAttempt(ctx, attemptID, accountID, credentialID, signCount, backupEligible, backupState, lastUsedMs, codeHash, codeExpiresAt)
}

func (s *failingPasskeyStore) CompletePasskeyRegistrationAttempt(ctx context.Context, attemptID, accountID uuid.UUID, cred store.StoredCredential, codeHash string, codeExpiresAt, nowMs int64) error {
	if s.failCompletePasskeyRegistrationAttempt {
		return errForcedStoreFailure
	}
	return s.Backend.CompletePasskeyRegistrationAttempt(ctx, attemptID, accountID, cred, codeHash, codeExpiresAt, nowMs)
}

func (s *failingPasskeyStore) ConsumePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, nowMs int64) (store.LinkAttempt, error) {
	if s.failConsumePasskeyLinkAttempt {
		return store.LinkAttempt{}, errForcedStoreFailure
	}
	return s.Backend.ConsumePasskeyLinkAttempt(ctx, id, accountID, nowMs)
}

func (s *failingPasskeyStore) CompletePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, cred store.StoredCredential, nowMs int64) (store.AuthMethod, error) {
	if s.failCompletePasskeyLinkAttempt {
		return store.AuthMethod{}, errForcedStoreFailure
	}
	return s.Backend.CompletePasskeyLinkAttempt(ctx, id, accountID, cred, nowMs)
}

func (s *failingPasskeyStore) SessionTokenByHash(ctx context.Context, hash string) (store.SessionRefreshToken, error) {
	if s.failSessionTokenByHash {
		return store.SessionRefreshToken{}, errForcedStoreFailure
	}
	return s.Backend.SessionTokenByHash(ctx, hash)
}

func (s *failingPasskeyStore) RevokeRefreshFamily(ctx context.Context, familyID uuid.UUID, nowMs int64) error {
	if s.failRevokeFamily {
		return errForcedStoreFailure
	}
	return s.Backend.RevokeRefreshFamily(ctx, familyID, nowMs)
}

func (s *failingPasskeyStore) RotateSessionRefresh(ctx context.Context, oldHash string, next store.SessionRefreshToken, graceUntil, pruneBeforeMs int64, now time.Time) (store.SessionRotateOutcome, error) {
	if s.unknownRotateResult {
		return store.SessionRotateOutcome{Result: store.SessionRotateResult(999)}, nil
	}
	return s.Backend.RotateSessionRefresh(ctx, oldHash, next, graceUntil, pruneBeforeMs, now)
}

func TestPasskeyStartStoreFailureIs500(t *testing.T) {
	h := newHarnessWithStore(t, nil, func(backend auth.Backend) auth.Backend {
		return &failingPasskeyStore{Backend: backend, failCreateLoginAttempt: true}
	})
	for _, path := range []string{"/auth/passkey/login/start", "/auth/passkey/register/start"} {
		code, body := h.postJSON(t, path, passkeyStartBody(clientRedirectURI, validTestChallenge))
		if code != 500 || body["error"] != "server_error" {
			t.Fatalf("%s with failing store: %d %v", path, code, body)
		}
	}
}

func TestPasskeyLoginStoreFailuresAre500(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*failingPasskeyStore)
	}{
		{name: "credential lookup", setup: func(s *failingPasskeyStore) { s.failPasskeyCredentialByID = true }},
		{name: "credential load", setup: func(s *failingPasskeyStore) { s.failListCredentials = true }},
		{name: "consume attempt", setup: func(s *failingPasskeyStore) { s.failConsumePasskeyLoginAttempt = true }},
		{name: "complete attempt", setup: func(s *failingPasskeyStore) { s.failCompletePasskeyLoginAttempt = true }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			failing := &failingPasskeyStore{}
			h := newHarnessWithStore(t, nil, func(backend auth.Backend) auth.Backend {
				failing.Backend = backend
				return failing
			})
			authn := newSoftwareAuth(t)
			accountID, _ := registerPasskeyAccount(t, h, authn)
			tc.setup(failing)

			start := h.startPasskey(t, false)
			code, body := h.finishPasskey(
				t, false, start.ceremonyID, authn.assertion(start.challenge, accountID[:], 1),
			)
			if code != 500 || body["error"] != "server_error" {
				t.Fatalf("login with failing store: %d %v", code, body)
			}
		})
	}
}

func TestPasskeyRegistrationCompleteFailureIs500(t *testing.T) {
	h := newHarnessWithStore(t, nil, func(backend auth.Backend) auth.Backend {
		return &failingPasskeyStore{Backend: backend, failCompletePasskeyRegistrationAttempt: true}
	})
	authn := newSoftwareAuth(t)
	start := h.startPasskey(t, true)
	code, body := h.finishPasskey(t, true, start.ceremonyID, authn.attestation(start.challenge))
	if code != 500 || body["error"] != "server_error" {
		t.Fatalf("register with failing completion: %d %v", code, body)
	}
}

func TestPasskeyLinkFinishStoreFailureIs500(t *testing.T) {
	h, failing := newFailingHarness(t, nil)
	accountID, _ := registerPasskeyAccount(t, h, newSoftwareAuth(t))
	h.userID = accountID
	access, _ := sessionAccessToken(t, h, "")

	code, body := authRequest(t, h, http.MethodPost, "/account/auth-methods/passkey/begin", access, nil)
	if code != 200 {
		t.Fatalf("link begin: %d %s", code, body)
	}
	var begin struct {
		CeremonyID string `json:"ceremony_id"`
	}
	if err := json.Unmarshal(body, &begin); err != nil {
		t.Fatal(err)
	}
	failing.failConsumePasskeyLinkAttempt = true
	code, _ = authRequest(
		t, h, http.MethodPost,
		"/account/auth-methods/passkey/finish?ceremony_id="+url.QueryEscape(begin.CeremonyID),
		access, []byte(`{}`),
	)
	if code != 500 {
		t.Fatalf("link finish with failing attempt store: %d", code)
	}
}

func TestPasskeyExpiredAttemptRejected(t *testing.T) {
	h := newHarness(t)
	authn := newSoftwareAuth(t)
	start := h.startPasskey(t, true)
	h.now = h.now.Add(11 * time.Minute)
	code, body := h.finishPasskey(t, true, start.ceremonyID, authn.attestation(start.challenge))
	if code != 400 || body["error"] != "invalid_request" {
		t.Fatalf("expired passkey attempt: %d %v", code, body)
	}
}

func TestPasskeyFinishOversizedBodyIs413(t *testing.T) {
	h := newHarness(t)
	code, _ := h.postJSON(
		t, "/auth/passkey/login/finish", []byte(strings.Repeat("a", (1<<20)+1)),
	)
	if code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized passkey body: %d", code)
	}
}

func TestPasskeyUnavailableWithoutSessions(t *testing.T) {
	h := newHarnessWithConfig(t, func(cfg *config.Config) {
		cfg.SessionRedirectURIs = nil
	})
	for _, path := range []string{"/auth/passkey/login/start", "/auth/passkey/register/start"} {
		code, body := h.postJSON(t, path, passkeyStartBody(clientRedirectURI, validTestChallenge))
		if code != http.StatusNotImplemented || body["error"] != "not_configured" {
			t.Fatalf("%s without sessions: %d %v", path, code, body)
		}
	}
	code, body := h.postJSON(t, "/auth/passkey/login/finish", []byte(`{}`))
	if code != http.StatusNotImplemented || body["error"] != "not_configured" {
		t.Fatalf("passkey finish without sessions: %d %v", code, body)
	}
}
