package auth

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/config"
	"github.com/asbplayer/asbplayer/server/internal/store"
)

const passkeyAttemptTTL = 10 * time.Minute

type passkeyService struct {
	wa           *webauthn.WebAuthn
	store        store.PasskeyStore
	redirectURIs []string
	now          func() time.Time
}

func newPasskeyService(cfg config.Config, st store.PasskeyStore, now func() time.Time) (*passkeyService, error) {
	wa, err := webauthn.New(&webauthn.Config{
		RPID:          cfg.WebAuthnRPID,
		RPDisplayName: "asbplayer",
		RPOrigins:     cfg.WebAuthnOrigins,
	})
	if err != nil {
		return nil, err
	}
	return &passkeyService{wa: wa, store: st, redirectURIs: append([]string(nil), cfg.SessionRedirectURIs...), now: now}, nil
}

var (
	errPasskeyInvalid = errors.New("invalid passkey ceremony")
	errPasskeyDenied  = errors.New("passkey verification failed")
	errPasskeyCorrupt = errors.New("corrupt passkey ceremony")
)

type passkeyUser struct {
	accountID uuid.UUID
	handle    []byte
	creds     []webauthn.Credential
}

func (u *passkeyUser) WebAuthnID() []byte                         { return u.handle }
func (u *passkeyUser) WebAuthnName() string                       { return u.accountID.String() }
func (u *passkeyUser) WebAuthnDisplayName() string                { return u.accountID.String() }
func (u *passkeyUser) WebAuthnCredentials() []webauthn.Credential { return u.creds }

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

type ceremonyPayload struct {
	Login    *webauthn.SessionData `json:"login,omitempty"`
	Register *webauthn.SessionData `json:"register,omitempty"`
}

func (s *passkeyService) allowedRedirectURI(raw string) bool {
	for _, uri := range s.redirectURIs {
		if raw == uri {
			return true
		}
	}
	return false
}

func (s *passkeyService) startLogin(ctx context.Context, redirectURI, codeChallenge string) (uuid.UUID, any, string, error) {
	if !s.allowedRedirectURI(redirectURI) {
		return uuid.Nil, nil, "", oidcError(400, "invalid_request", "redirect_uri not allowed")
	}
	if !validPKCEChallenge(codeChallenge) {
		return uuid.Nil, nil, "", oidcError(400, "invalid_request", "invalid code_challenge")
	}
	options, loginSession, err := s.wa.BeginDiscoverableLogin(
		webauthn.WithUserVerification(protocol.VerificationRequired),
	)
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	payload, err := json.Marshal(ceremonyPayload{Login: loginSession})
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	attemptID, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	appState, err := randomURLToken(32)
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	now := s.now()
	attempt := store.LoginAttempt{
		ID: attemptID, Method: store.MethodPasskey, RedirectURI: redirectURI, AppState: appState,
		CodeChallenge: codeChallenge, Scopes: append([]string(nil), defaultScopes...),
		ScopeMode: store.ScopeModeDefault, ExpiresAt: now.Add(passkeyAttemptTTL).UnixMilli(),
		CreatedAt: now.UnixMilli(), WebAuthnOperation: "login", WebAuthnCeremonyPayload: string(payload),
	}
	if err := s.store.CreateLoginAttempt(ctx, attempt); err != nil {
		return uuid.Nil, nil, "", err
	}
	return attemptID, options, appState, nil
}

func (s *passkeyService) startRegistration(ctx context.Context, redirectURI, codeChallenge string) (uuid.UUID, any, string, error) {
	if !s.allowedRedirectURI(redirectURI) {
		return uuid.Nil, nil, "", oidcError(400, "invalid_request", "redirect_uri not allowed")
	}
	if !validPKCEChallenge(codeChallenge) {
		return uuid.Nil, nil, "", oidcError(400, "invalid_request", "invalid code_challenge")
	}
	accountID, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, nil, "", err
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
		return uuid.Nil, nil, "", err
	}
	payload, err := json.Marshal(ceremonyPayload{Register: registerSession})
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	attemptID, err := uuid.NewV7()
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	appState, err := randomURLToken(32)
	if err != nil {
		return uuid.Nil, nil, "", err
	}
	now := s.now()
	attempt := store.LoginAttempt{
		ID: attemptID, Method: store.MethodPasskey, RedirectURI: redirectURI, AppState: appState,
		CodeChallenge: codeChallenge, Scopes: append([]string(nil), defaultScopes...),
		ScopeMode: store.ScopeModeDefault, ExpiresAt: now.Add(passkeyAttemptTTL).UnixMilli(),
		CreatedAt: now.UnixMilli(), WebAuthnOperation: "register",
		WebAuthnProposedAccountID: accountID, WebAuthnCeremonyPayload: string(payload),
	}
	if err := s.store.CreateLoginAttempt(ctx, attempt); err != nil {
		return uuid.Nil, nil, "", err
	}
	return attemptID, creation, appState, nil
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

func (s *passkeyService) finishLogin(ctx context.Context, ceremonyID uuid.UUID, body []byte) (string, error) {
	now := s.now()
	attempt, err := s.store.ConsumePasskeyLoginAttempt(ctx, ceremonyID, "login", now.UnixMilli())
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return "", errPasskeyInvalid
		}
		return "", err
	}
	var payload ceremonyPayload
	if err := json.Unmarshal([]byte(attempt.WebAuthnCeremonyPayload), &payload); err != nil {
		return "", errPasskeyCorrupt
	}
	if payload.Login == nil {
		return "", errPasskeyCorrupt
	}
	parsed, err := protocol.ParseCredentialRequestResponseBytes(body)
	if err != nil || len(parsed.Response.UserHandle) == 0 {
		return "", errPasskeyDenied
	}
	stored, err := s.store.PasskeyCredentialByID(ctx, b64url(parsed.RawID))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return "", errPasskeyDenied
		}
		return "", err
	}
	user, err := s.loadUser(ctx, stored.AccountID)
	if err != nil {
		return "", err
	}
	loginSession := *payload.Login
	loginSession.UserID = user.WebAuthnID()
	credential, err := s.wa.ValidateLogin(user, loginSession, parsed)
	if err != nil {
		return "", errPasskeyDenied
	}
	sessionCode, err := store.NewLoginCode()
	if err != nil {
		return "", err
	}
	codeExpiresAt := now.Add(sessionCodeTTL).UnixMilli()
	if err := s.store.CompletePasskeyLoginAttempt(
		ctx, attempt.ID, stored.AccountID, b64url(credential.ID),
		credential.Authenticator.SignCount, credential.Flags.BackupEligible,
		credential.Flags.BackupState, now.UnixMilli(), store.HashToken(sessionCode), codeExpiresAt,
	); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return "", errPasskeyInvalid
		}
		return "", err
	}
	return codeRedirect(attempt.RedirectURI, sessionCode, attempt.AppState), nil
}

func (s *passkeyService) finishRegistration(ctx context.Context, ceremonyID uuid.UUID, body []byte) (string, error) {
	now := s.now()
	attempt, err := s.store.ConsumePasskeyLoginAttempt(ctx, ceremonyID, "register", now.UnixMilli())
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return "", errPasskeyInvalid
		}
		return "", err
	}
	var payload ceremonyPayload
	if err := json.Unmarshal([]byte(attempt.WebAuthnCeremonyPayload), &payload); err != nil {
		return "", errPasskeyCorrupt
	}
	if payload.Register == nil || attempt.WebAuthnProposedAccountID == uuid.Nil {
		return "", errPasskeyCorrupt
	}
	cred, err := s.finishRegistrationCredential(body, payload.Register, attempt.WebAuthnProposedAccountID)
	if err != nil {
		return "", err
	}
	sessionCode, err := store.NewLoginCode()
	if err != nil {
		return "", err
	}
	codeExpiresAt := now.Add(sessionCodeTTL).UnixMilli()
	if err := s.store.CompletePasskeyRegistrationAttempt(
		ctx, attempt.ID, attempt.WebAuthnProposedAccountID, cred,
		store.HashToken(sessionCode), codeExpiresAt, now.UnixMilli(),
	); err != nil {
		return "", err
	}
	return codeRedirect(attempt.RedirectURI, sessionCode, attempt.AppState), nil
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
	now := s.now()
	if err := s.store.CreateLinkAttempt(ctx, store.LinkAttempt{
		ID: ceremonyID, Method: store.MethodPasskey, AccountID: accountID,
		ExpiresAt: now.Add(passkeyAttemptTTL).UnixMilli(), CreatedAt: now.UnixMilli(),
		WebAuthnCeremonyPayload: string(payload),
	}); err != nil {
		return uuid.Nil, nil, err
	}
	return ceremonyID, creation, nil
}

func (s *passkeyService) finishLink(ctx context.Context, accountID, ceremonyID uuid.UUID, body []byte) (store.AuthMethod, error) {
	now := s.now()
	attempt, err := s.store.ConsumePasskeyLinkAttempt(ctx, ceremonyID, accountID, now.UnixMilli())
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return store.AuthMethod{}, errPasskeyInvalid
		}
		return store.AuthMethod{}, err
	}
	var payload ceremonyPayload
	if err := json.Unmarshal([]byte(attempt.WebAuthnCeremonyPayload), &payload); err != nil {
		return store.AuthMethod{}, errPasskeyCorrupt
	}
	if payload.Register == nil {
		return store.AuthMethod{}, errPasskeyCorrupt
	}
	cred, err := s.finishRegistrationCredential(body, payload.Register, accountID)
	if err != nil {
		return store.AuthMethod{}, err
	}
	return s.store.CompletePasskeyLinkAttempt(ctx, attempt.ID, accountID, cred, now.UnixMilli())
}
