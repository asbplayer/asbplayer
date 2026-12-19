package auth

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/store"
)

// loginFlowCompleter is the part of the session store passkey login needs to
// turn a valid passkey assertion into an authorization code.
type loginFlowCompleter interface {
	CompleteLoginFlow(ctx context.Context, id, userID uuid.UUID, methods []amr.Value) (code, redirectURI, state string, err error)
}

// passkeyService implements passkey registration/login ceremonies on top of
// go-webauthn and completes login flows on success.
type passkeyStore interface {
	store.PasskeyStore
	store.AccountStore
	GetPendingLoginFlow(ctx context.Context, id uuid.UUID, nowMs int64) (store.LoginFlow, error)
}

type passkeyService struct {
	wa    *webauthn.WebAuthn
	store passkeyStore
	flows loginFlowCompleter
	now   func() time.Time
}

func newPasskeyService(cfg config.Config, st passkeyStore, flows loginFlowCompleter, now func() time.Time) (*passkeyService, error) {
	wa, err := webauthn.New(&webauthn.Config{
		RPID:          cfg.WebAuthnRPID,
		RPDisplayName: "asbplayer",
		RPOrigins:     cfg.WebAuthnOrigins,
	})
	if err != nil {
		return nil, err
	}
	return &passkeyService{wa: wa, store: st, flows: flows, now: now}, nil
}

var (
	errPasskeyInvalid = errors.New("invalid passkey ceremony")
	errPasskeyDenied  = errors.New("passkey verification failed")
)

type passkeyUser struct {
	accountID uuid.UUID
	handle    []byte
	creds     []webauthn.Credential
}

func (u *passkeyUser) WebAuthnID() []byte          { return u.handle }
func (u *passkeyUser) WebAuthnName() string        { return u.accountID.String() }
func (u *passkeyUser) WebAuthnDisplayName() string { return u.accountID.String() }
func (u *passkeyUser) WebAuthnCredentials() []webauthn.Credential {
	return u.creds
}

func b64url(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func (s *passkeyService) loadUser(ctx context.Context, accountID uuid.UUID) (*passkeyUser, error) {
	stored, err := s.store.PasskeyCredentials(ctx, accountID)
	if err != nil {
		return nil, err
	}
	u := &passkeyUser{accountID: accountID, handle: accountID[:]}
	for _, c := range stored {
		rawID, err := base64.RawURLEncoding.DecodeString(c.CredentialID)
		if err != nil {
			continue
		}
		transports := []protocol.AuthenticatorTransport{}
		if c.Transports != "" {
			for _, t := range strings.Split(c.Transports, ",") {
				transports = append(transports, protocol.AuthenticatorTransport(t))
			}
		}
		u.creds = append(u.creds, webauthn.Credential{
			ID:            rawID,
			PublicKey:     c.PublicKey,
			Transport:     transports,
			Authenticator: webauthn.Authenticator{SignCount: c.SignCount},
			Flags: webauthn.CredentialFlags{
				BackupEligible: c.BackupEligible,
				BackupState:    c.BackupState,
			},
		})
	}
	return u, nil
}

// WebAuthn responses can exceed the small JSON resource body cap (e.g.
// attestation payloads), so allow a larger bounded read.
const maxPasskeyBodyBytes = 1 << 20

func writePasskeyJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

type ceremonyPayload struct {
	Login    *webauthn.SessionData `json:"login"`
	Register *webauthn.SessionData `json:"register"`
}

func (s *passkeyService) begin(w http.ResponseWriter, r *http.Request, flowID uuid.UUID, flowVerifier string) {
	ctx := r.Context()
	flow, err := s.store.GetPendingLoginFlow(ctx, flowID, s.now().UnixMilli())
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "unknown or expired auth_request_id")
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "load login flow failed")
		}
		return
	}
	if !pkceValid(flowVerifier, flow.CodeChallenge) {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "unknown or expired auth_request_id")
		return
	}
	accountID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "internal error")
		return
	}
	user := &passkeyUser{accountID: accountID, handle: accountID[:]}
	creation, registerSession, err := s.wa.BeginRegistration(user,
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementRequired,
			UserVerification: protocol.VerificationRequired,
		}),
		webauthn.WithConveyancePreference(protocol.PreferNoAttestation),
	)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "begin registration failed")
		return
	}
	assertion, loginSession, err := s.wa.BeginDiscoverableLogin(
		webauthn.WithUserVerification(protocol.VerificationRequired),
	)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "begin login failed")
		return
	}
	payload, _ := json.Marshal(ceremonyPayload{Login: loginSession, Register: registerSession})
	ceremonyID, err := uuid.NewV7()
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "internal error")
		return
	}
	if err := s.store.StoreWebauthnCeremony(ctx, ceremonyID, store.CeremonyKindPasskey,
		flowID, accountID, string(payload), s.now().Add(10*time.Minute).UnixMilli()); err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "store ceremony failed")
		return
	}
	writePasskeyJSON(w, map[string]any{
		"ceremony_id":      ceremonyID.String(),
		"login_options":    assertion,
		"register_options": creation,
	})
}

func (s *passkeyService) finish(w http.ResponseWriter, r *http.Request, ceremonyID uuid.UUID) {
	ctx := r.Context()
	payload, userID, authRequestID, expiresMs, err := s.store.ConsumeWebauthnCeremony(ctx, ceremonyID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, 400, "invalid_request", "unknown or expired ceremony")
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "load ceremony failed")
		}
		return
	}
	if expiresMs <= s.now().UnixMilli() {
		httpx.WriteJSONError(w, 400, "invalid_request", "unknown or expired ceremony")
		return
	}
	var ceremony ceremonyPayload
	if err := json.Unmarshal([]byte(payload), &ceremony); err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "corrupt ceremony")
		return
	}
	if r.Body == nil {
		httpx.WriteJSONError(w, 400, "invalid_request", "invalid passkey response")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPasskeyBodyBytes))
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			httpx.WriteJSONError(w, http.StatusRequestEntityTooLarge, "invalid_request", "request body too large")
		} else {
			httpx.WriteJSONError(w, 400, "invalid_request", "invalid passkey response")
		}
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	var probe struct {
		Response map[string]json.RawMessage `json:"response"`
	}
	if err := json.Unmarshal(body, &probe); err != nil {
		httpx.WriteJSONError(w, 400, "invalid_request", "malformed JSON body")
		return
	}
	_, isAttestation := probe.Response["attestationObject"]
	_, isAssertion := probe.Response["signature"]
	switch {
	case isAttestation:
		s.finishRegistration(w, ctx, body, ceremony.Register, userID, authRequestID)
	case isAssertion:
		s.finishLogin(w, ctx, body, ceremony.Login, authRequestID)
	default:
		httpx.WriteJSONError(w, 401, "access_denied", "passkey verification failed")
	}
}

func (s *passkeyService) finishRegistrationCredential(body []byte, session *webauthn.SessionData, accountID uuid.UUID) (store.StoredCredential, error) {
	if session == nil {
		return store.StoredCredential{}, errPasskeyInvalid
	}
	parsed, err := protocol.ParseCredentialCreationResponseBytes(body)
	if err != nil {
		return store.StoredCredential{}, errPasskeyDenied
	}
	user := &passkeyUser{accountID: accountID, handle: accountID[:]}
	credential, err := s.wa.CreateCredential(user, *session, parsed)
	if err != nil {
		return store.StoredCredential{}, errPasskeyDenied
	}
	transports := make([]string, len(credential.Transport))
	for i, t := range credential.Transport {
		transports[i] = string(t)
	}
	methodID, err := uuid.NewV7()
	if err != nil {
		return store.StoredCredential{}, err
	}
	return store.StoredCredential{
		MethodID: methodID, CredentialID: b64url(credential.ID),
		PublicKey: credential.PublicKey, SignCount: credential.Authenticator.SignCount,
		BackupEligible: credential.Flags.BackupEligible, BackupState: credential.Flags.BackupState,
		Transports: strings.Join(transports, ","),
	}, nil
}

func (s *passkeyService) finishRegistration(w http.ResponseWriter, ctx context.Context, body []byte, session *webauthn.SessionData, userID, authRequestID uuid.UUID) {
	cred, err := s.finishRegistrationCredential(body, session, userID)
	if err != nil {
		if errors.Is(err, errPasskeyDenied) {
			httpx.WriteJSONError(w, 401, "access_denied", "registration failed")
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "corrupt ceremony")
		}
		return
	}
	if err := s.store.CreatePasskeyAccount(ctx, userID, cred); err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "create account failed")
		return
	}
	s.completeLogin(w, ctx, authRequestID, userID, []amr.Value{amr.WebAuthn})
}

func (s *passkeyService) beginLink(ctx context.Context, accountID uuid.UUID) (uuid.UUID, any, error) {
	user, err := s.loadUser(ctx, accountID)
	if err != nil {
		return uuid.Nil, nil, err
	}
	creation, registerSession, err := s.wa.BeginRegistration(user,
		webauthn.WithExclusions(webauthn.Credentials(user.creds).CredentialDescriptors()),
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementRequired,
			UserVerification: protocol.VerificationRequired,
		}),
		webauthn.WithConveyancePreference(protocol.PreferNoAttestation),
	)
	if err != nil {
		return uuid.Nil, nil, err
	}
	payload, err := json.Marshal(ceremonyPayload{Register: registerSession})
	if err != nil {
		return uuid.Nil, nil, err
	}
	ceremonyID, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, nil, err
	}
	if err := s.store.StoreWebauthnCeremony(ctx, ceremonyID, store.CeremonyKindPasskeyLink, uuid.Nil, accountID, string(payload),
		s.now().Add(10*time.Minute).UnixMilli()); err != nil {
		return uuid.Nil, nil, err
	}
	return ceremonyID, creation, nil
}

func (s *passkeyService) finishLink(ctx context.Context, accountID, ceremonyID uuid.UUID, body []byte) (store.AuthMethod, error) {
	payload, userID, authRequestID, expiresMs, err := s.store.ConsumeWebauthnCeremony(ctx, ceremonyID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return store.AuthMethod{}, errPasskeyInvalid
		}
		return store.AuthMethod{}, err
	}
	if expiresMs <= s.now().UnixMilli() {
		return store.AuthMethod{}, errPasskeyInvalid
	}
	if userID != accountID || authRequestID != uuid.Nil {
		return store.AuthMethod{}, errPasskeyInvalid
	}
	var ceremony ceremonyPayload
	if err := json.Unmarshal([]byte(payload), &ceremony); err != nil {
		return store.AuthMethod{}, err
	}
	if ceremony.Register == nil {
		return store.AuthMethod{}, errors.New("corrupt passkey ceremony")
	}
	if len(bytes.TrimSpace(body)) == 0 {
		return store.AuthMethod{}, errPasskeyInvalid
	}
	var probe struct {
		Response map[string]json.RawMessage `json:"response"`
	}
	if err := json.Unmarshal(body, &probe); err != nil {
		return store.AuthMethod{}, errPasskeyInvalid
	}
	if _, ok := probe.Response["attestationObject"]; !ok {
		return store.AuthMethod{}, errPasskeyDenied
	}
	cred, err := s.finishRegistrationCredential(body, ceremony.Register, accountID)
	if err != nil {
		return store.AuthMethod{}, err
	}
	return s.store.AddPasskeyCredential(ctx, accountID, cred)
}

func (s *passkeyService) finishLogin(w http.ResponseWriter, ctx context.Context, body []byte, session *webauthn.SessionData, authRequestID uuid.UUID) {
	if session == nil {
		httpx.WriteJSONError(w, 500, "server_error", "corrupt ceremony")
		return
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(body)
	if err != nil || len(parsed.Response.UserHandle) == 0 {
		httpx.WriteJSONError(w, 401, "access_denied", "login failed")
		return
	}
	stored, err := s.store.PasskeyCredentialByID(ctx, b64url(parsed.RawID))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, 401, "access_denied", "login failed")
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "login lookup failed")
		}
		return
	}
	user, err := s.loadUser(ctx, stored.AccountID)
	if err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "load credential failed")
		return
	}
	loginSession := *session
	loginSession.UserID = user.WebAuthnID()
	credential, err := s.wa.ValidateLogin(user, loginSession, parsed)
	if err != nil {
		httpx.WriteJSONError(w, 401, "access_denied", "login failed")
		return
	}
	if err := s.store.UpdatePasskeyLogin(ctx, b64url(credential.ID),
		credential.Authenticator.SignCount, credential.Flags.BackupEligible,
		credential.Flags.BackupState, s.now().UnixMilli()); err != nil {
		httpx.WriteJSONError(w, 500, "server_error", "update credential failed")
		return
	}
	s.completeLogin(w, ctx, authRequestID, user.accountID, []amr.Value{amr.WebAuthn})
}

// completeLogin finishes the login flow (if any) and returns the client
// redirect carrying the one-time code.
func (s *passkeyService) completeLogin(w http.ResponseWriter, ctx context.Context, flowID, userID uuid.UUID, methods []amr.Value) {
	if flowID == uuid.Nil {
		httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "auth_request_id required")
		return
	}
	code, redirectURI, state, err := s.flows.CompleteLoginFlow(ctx, flowID, userID, methods)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			httpx.WriteJSONError(w, http.StatusBadRequest, "invalid_request", "unknown or expired login flow")
		} else {
			httpx.WriteJSONError(w, 500, "server_error", "complete login flow failed")
		}
		return
	}
	writePasskeyJSON(w, map[string]any{
		"account_id": userID.String(),
		"redirect":   codeRedirect(redirectURI, code, state),
	})
}
