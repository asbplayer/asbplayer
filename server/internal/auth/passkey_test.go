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

	"github.com/asbplayer/asbplayer/server/internal/amr"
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

func beginOptions(t *testing.T, begin map[string]any, field string) map[string]any {
	t.Helper()
	opts, ok := begin[field].(map[string]any)
	if !ok {
		t.Fatalf("begin missing %s: %v", field, begin)
	}
	return unwrapOptions(t, opts)
}

func TestPasskeyRegisterAndLogin(t *testing.T) {
	h := newHarness(t)
	st := h.store
	authn := newSoftwareAuth(t)

	// Register.
	flowID := h.startLoginFlow(t)
	code, begin := h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin: %d %v", code, begin)
	}
	options := beginOptions(t, begin, "register_options")
	challenge, _ := options["challenge"].(string)
	ceremonyID, _ := begin["ceremony_id"].(string)
	if challenge == "" || ceremonyID == "" {
		t.Fatalf("begin response: %v", begin)
	}
	code, fin := h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.attestation(challenge))
	if code != 200 {
		t.Fatalf("register finish: %d %v", code, fin)
	}
	accountID, _ := fin["account_id"].(string)
	if fin["redirect"] == nil || fin["redirect"] == "" {
		t.Fatalf("register finish missing redirect: %v", fin)
	}
	uid, err := uuid.Parse(accountID)
	if err != nil {
		t.Fatalf("account_id %q: %v", accountID, err)
	}

	// Stored credential is linked to the account.
	stored, err := st.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil || stored.AccountID != uid {
		t.Fatalf("stored credential: %+v err=%v", stored, err)
	}

	// Login.
	flowID = h.startLoginFlow(t)
	code, begin = h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin: %d %v", code, begin)
	}
	options = beginOptions(t, begin, "login_options")
	challenge, _ = options["challenge"].(string)
	ceremonyID, _ = begin["ceremony_id"].(string)
	code, fin = h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.assertion(challenge, uid[:], 1))
	if code != 200 {
		t.Fatalf("login finish: %d %v", code, fin)
	}
	if fin["account_id"] != accountID || fin["redirect"] == nil || fin["redirect"] == "" {
		t.Fatalf("login result: %v", fin)
	}
	updated, err := st.PasskeyCredentialByID(context.Background(), b64u(authn.credID))
	if err != nil || updated.SignCount != 1 {
		t.Fatalf("sign count not updated: %+v err=%v", updated, err)
	}

	// Unknown credential assertion fails.
	flowID = h.startLoginFlow(t)
	code, begin = h.postJSON(t, passkeyBeginPath(flowID), nil)
	options = beginOptions(t, begin, "login_options")
	challenge, _ = options["challenge"].(string)
	ceremonyID, _ = begin["ceremony_id"].(string)
	unknown := newSoftwareAuth(t)
	code, body := h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, unknown.assertion(challenge, uid[:], 0))
	if code != 401 || body["error"] != "access_denied" {
		t.Fatalf("unknown credential login: %d %v", code, body)
	}

	// A failed finish consumes the ceremony: retrying it must fail.
	flowID = h.startLoginFlow(t)
	code, begin = h.postJSON(t, passkeyBeginPath(flowID), nil)
	options = beginOptions(t, begin, "login_options")
	challenge, _ = options["challenge"].(string)
	ceremonyID, _ = begin["ceremony_id"].(string)
	code, body = h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, []byte(`{"id":"bogus"}`))
	if code != 401 || body["error"] != "access_denied" {
		t.Fatalf("bogus login finish: %d %v", code, body)
	}
	code, _ = h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.assertion(challenge, uid[:], 5))
	if code != 400 {
		t.Fatalf("consumed ceremony accepted: %d", code)
	}

	// Second login with a fresh ceremony and higher sign count succeeds.
	flowID = h.startLoginFlow(t)
	code, begin = h.postJSON(t, passkeyBeginPath(flowID), nil)
	options = beginOptions(t, begin, "login_options")
	challenge, _ = options["challenge"].(string)
	ceremonyID, _ = begin["ceremony_id"].(string)
	code, fin = h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.assertion(challenge, uid[:], 2))
	if code != 200 {
		t.Fatalf("second login finish: %d %v", code, fin)
	}
}

func TestPasskeyBeginRequiresLoginFlow(t *testing.T) {
	h := newHarness(t)
	code, _ := h.postJSON(t, "/auth/passkey/begin", nil)
	if code != 400 {
		t.Fatalf("begin without auth_request_id: %d", code)
	}
	code, _ = h.postJSON(t, "/auth/passkey/begin?auth_request_id="+url.QueryEscape("x")+"&flow_verifier=", nil)
	if code != 400 {
		t.Fatalf("begin with empty flow_verifier: %d", code)
	}
	flowID := h.startLoginFlow(t)
	code, _ = h.postJSON(
		t,
		"/auth/passkey/begin?"+url.Values{"auth_request_id": {flowID}, "flow_verifier": {strings.Repeat("b", 43)}}.Encode(),
		nil,
	)
	if code != 400 {
		t.Fatalf("begin with wrong flow_verifier: %d", code)
	}
	code, _ = h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin with matching flow_verifier: %d", code)
	}
}

var errForcedStoreFailure = errors.New("forced store failure")

type failingPasskeyStore struct {
	auth.Backend
	failListCredentials       bool
	failPasskeyCredentialByID bool
	failPendingLoginFlow      bool
	failCompleteLoginFlow     bool
	failConsumeCeremony       bool
	failSessionTokenByHash    bool
	failRevokeFamily          bool
	unknownRotateResult       bool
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

func (s *failingPasskeyStore) GetPendingLoginFlow(ctx context.Context, id uuid.UUID, nowMs int64) (store.LoginFlow, error) {
	if s.failPendingLoginFlow {
		return store.LoginFlow{}, errForcedStoreFailure
	}
	return s.Backend.GetPendingLoginFlow(ctx, id, nowMs)
}

func (s *failingPasskeyStore) CompleteLoginFlow(ctx context.Context, id, userID uuid.UUID, methods []amr.Value) (string, string, string, error) {
	if s.failCompleteLoginFlow {
		return "", "", "", errForcedStoreFailure
	}
	return s.Backend.CompleteLoginFlow(ctx, id, userID, methods)
}

func (s *failingPasskeyStore) ConsumeWebauthnCeremony(ctx context.Context, id uuid.UUID) (string, uuid.UUID, uuid.UUID, int64, error) {
	if s.failConsumeCeremony {
		return "", uuid.Nil, uuid.Nil, 0, errForcedStoreFailure
	}
	return s.Backend.ConsumeWebauthnCeremony(ctx, id)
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

func TestPasskeyBeginStoreFailureIs500(t *testing.T) {
	h := newHarnessWithStore(t, nil, func(backend auth.Backend) auth.Backend {
		return &failingPasskeyStore{Backend: backend, failPendingLoginFlow: true}
	})
	flowID := h.startLoginFlow(t)
	code, body := h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 500 || body["error"] != "server_error" {
		t.Fatalf("begin with failing store: %d %v", code, body)
	}
}

func TestPasskeyLoginStoreFailuresAre500(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(*failingPasskeyStore)
	}{
		{name: "credential lookup", setup: func(s *failingPasskeyStore) { s.failPasskeyCredentialByID = true }},
		{name: "credential load", setup: func(s *failingPasskeyStore) { s.failListCredentials = true }},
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

			flowID := h.startLoginFlow(t)
			code, begin := h.postJSON(t, passkeyBeginPath(flowID), nil)
			if code != 200 {
				t.Fatalf("begin: %d %v", code, begin)
			}
			options := beginOptions(t, begin, "login_options")
			challenge, _ := options["challenge"].(string)
			ceremonyID, _ := begin["ceremony_id"].(string)
			code, body := h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.assertion(challenge, accountID[:], 1))
			if code != 500 || body["error"] != "server_error" {
				t.Fatalf("login with failing store: %d %v", code, body)
			}
		})
	}
}

func TestPasskeyCompleteLoginFlowFailureIs500(t *testing.T) {
	h := newHarnessWithStore(t, nil, func(backend auth.Backend) auth.Backend {
		return &failingPasskeyStore{Backend: backend, failCompleteLoginFlow: true}
	})
	authn := newSoftwareAuth(t)
	flowID := h.startLoginFlow(t)
	code, begin := h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin: %d %v", code, begin)
	}
	options := beginOptions(t, begin, "register_options")
	challenge, _ := options["challenge"].(string)
	ceremonyID, _ := begin["ceremony_id"].(string)
	code, body := h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, authn.attestation(challenge))
	if code != 500 || body["error"] != "server_error" {
		t.Fatalf("register with failing login completion: %d %v", code, body)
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
	failing.failConsumeCeremony = true
	code, _ = authRequest(
		t, h, http.MethodPost,
		"/account/auth-methods/passkey/finish?ceremony_id="+url.QueryEscape(begin.CeremonyID),
		access, []byte(`{}`),
	)
	if code != 500 {
		t.Fatalf("link finish with failing ceremony store: %d", code)
	}
}

func TestPasskeyFinishOversizedBodyIs413(t *testing.T) {
	h := newHarness(t)
	flowID := h.startLoginFlow(t)
	code, begin := h.postJSON(t, passkeyBeginPath(flowID), nil)
	if code != 200 {
		t.Fatalf("begin: %d %v", code, begin)
	}
	ceremonyID, _ := begin["ceremony_id"].(string)
	code, _ = h.postJSON(t, "/auth/passkey/finish?ceremony_id="+ceremonyID, []byte(strings.Repeat("a", (1<<20)+1)))
	if code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized passkey body: %d", code)
	}
}

func TestPasskeyUnavailableWithoutSessions(t *testing.T) {
	h := newHarnessWithConfig(t, func(cfg *config.Config) {
		cfg.SessionRedirectURIs = nil
	})
	code, body := h.postJSON(t, passkeyBeginPath(uuid.Must(uuid.NewV7()).String()), nil)
	if code != http.StatusNotImplemented || body["error"] != "not_configured" {
		t.Fatalf("passkey without sessions: %d %v", code, body)
	}
}
