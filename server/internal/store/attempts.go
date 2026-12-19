package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
)

const (
	MethodOAuth2  = "oauth2"
	MethodPasskey = "passkey"
)

// LoginAttempt is a single unauthenticated login transaction and, after
// completion, the session authorization code grant.
type LoginAttempt struct {
	ID                        uuid.UUID
	Method                    string
	RedirectURI               string
	AppState                  string
	CodeChallenge             string
	Scopes                    []string
	ScopeMode                 ScopeMode
	ExpiresAt                 int64
	CreatedAt                 int64
	AuthConsumedAt            *int64
	AccountID                 uuid.UUID
	AMR                       []amr.Value
	CodeHash                  *string
	CodeExpiresAt             *int64
	CodeConsumedAt            *int64
	OIDCProvider              string
	OIDCState                 string
	OIDCNonce                 string
	OIDCCodeVerifier          string
	OIDCCallbackURI           string
	WebAuthnOperation         string
	WebAuthnProposedAccountID uuid.UUID
	WebAuthnCeremonyPayload   string
}

// LinkAttempt is a single authenticated account-linking transaction.
type LinkAttempt struct {
	ID                      uuid.UUID
	Method                  string
	AccountID               uuid.UUID
	ExpiresAt               int64
	CreatedAt               int64
	AuthConsumedAt          *int64
	CompletedAt             *int64
	OIDCProvider            string
	OIDCState               string
	OIDCNonce               string
	OIDCCodeVerifier        string
	OIDCCallbackURI         string
	OIDCVerifiedAt          *int64
	OIDCKind                string
	OIDCIssuer              string
	OIDCSub                 string
	WebAuthnCeremonyPayload string
}

func (s *SQLStore) CreateLoginAttempt(ctx context.Context, a LoginAttempt) error {
	now := time.Now().UnixMilli()
	_ = s.dialect.deleteExpiredLoginAttempts(ctx, now)
	if err := s.dialect.insertLoginAttempt(ctx, a); err != nil {
		return fmt.Errorf("create login attempt: %w", err)
	}
	return nil
}

func (s *SQLStore) ConsumeOIDCLoginAttempt(ctx context.Context, state string, nowMs int64) (LoginAttempt, error) {
	a, err := s.dialect.consumeOIDCLoginAttemptByState(ctx, state, nowMs)
	if err != nil {
		return LoginAttempt{}, fmt.Errorf("consume OIDC login attempt: %w", err)
	}
	return a, nil
}

func (s *SQLStore) ConsumePasskeyLoginAttempt(ctx context.Context, id uuid.UUID, operation string, nowMs int64) (LoginAttempt, error) {
	a, err := s.dialect.consumePasskeyLoginAttempt(ctx, id, operation, nowMs)
	if err != nil {
		return LoginAttempt{}, fmt.Errorf("consume passkey login attempt: %w", err)
	}
	return a, nil
}

func (s *SQLStore) GetLoginAttemptByCodeHash(ctx context.Context, codeHash string) (LoginAttempt, error) {
	a, err := s.dialect.getLoginAttemptByCodeHash(ctx, nil, codeHash)
	if err != nil {
		return LoginAttempt{}, fmt.Errorf("get login attempt by code hash: %w", err)
	}
	return a, nil
}

func (s *SQLStore) CompleteOIDCLoginAttempt(ctx context.Context, attemptID, newAccountID, methodID uuid.UUID, kind, issuer, sub, codeHash string, codeExpiresAt, nowMs int64) (uuid.UUID, error) {
	methodAMR := amr.OIDC
	if kind == MethodOAuth2 {
		methodAMR = amr.OAuth2
	}
	amrValue := joinAMR([]amr.Value{methodAMR})
	for range 3 {
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return uuid.Nil, fmt.Errorf("complete OIDC login attempt: begin transaction: %w", err)
		}
		accountID := newAccountID
		existing, err := s.dialect.authMethodByIssuerSub(ctx, tx, issuer, sub)
		switch {
		case err == nil:
			if err := s.dialect.updateAuthMethodLastUsed(ctx, tx, existing.ID, nowMs); err != nil {
				tx.Rollback()
				return uuid.Nil, fmt.Errorf("complete OIDC login attempt: update last used: %w", err)
			}
			accountID = existing.AccountID
		case errors.Is(err, ErrNotFound):
			if err := s.dialect.ensureAccount(ctx, tx, newAccountID, nowMs); err != nil {
				tx.Rollback()
				return uuid.Nil, fmt.Errorf("complete OIDC login attempt: ensure account: %w", err)
			}
			n, err := s.dialect.insertOIDCMethodIfAbsent(ctx, tx, newAccountID, methodID, kind, issuer, sub, nowMs)
			if err != nil {
				tx.Rollback()
				return uuid.Nil, fmt.Errorf("complete OIDC login attempt: insert method: %w", err)
			}
			if n == 0 {
				tx.Rollback()
				continue
			}
		default:
			tx.Rollback()
			return uuid.Nil, fmt.Errorf("complete OIDC login attempt: lookup identity: %w", err)
		}
		if _, err := s.dialect.completeLoginAttempt(ctx, tx, attemptID, accountID, amrValue, codeHash, codeExpiresAt); err != nil {
			tx.Rollback()
			return uuid.Nil, fmt.Errorf("complete OIDC login attempt: complete attempt: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return uuid.Nil, fmt.Errorf("complete OIDC login attempt: commit: %w", err)
		}
		return accountID, nil
	}
	return uuid.Nil, ErrConflict
}

func (s *SQLStore) CompletePasskeyLoginAttempt(ctx context.Context, attemptID, accountID uuid.UUID, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64, codeHash string, codeExpiresAt int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("complete passkey login attempt: begin transaction: %w", err)
	}
	defer tx.Rollback()
	n, err := s.dialect.updatePasskeyLogin(ctx, tx, credentialID, signCount, backupEligible, backupState, lastUsedMs)
	if err != nil {
		return fmt.Errorf("complete passkey login attempt: update credential: %w", err)
	}
	if n == 0 {
		return ErrNotFound
	}
	amrValue := joinAMR([]amr.Value{amr.WebAuthn})
	if _, err := s.dialect.completeLoginAttempt(ctx, tx, attemptID, accountID, amrValue, codeHash, codeExpiresAt); err != nil {
		return fmt.Errorf("complete passkey login attempt: complete attempt: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("complete passkey login attempt: commit: %w", err)
	}
	return nil
}

func (s *SQLStore) CompletePasskeyRegistrationAttempt(ctx context.Context, attemptID, accountID uuid.UUID, cred StoredCredential, codeHash string, codeExpiresAt, nowMs int64) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("complete passkey registration attempt: begin transaction: %w", err)
	}
	defer tx.Rollback()
	if err := s.dialect.createPasskeyAccount(ctx, tx, accountID, cred, nowMs); err != nil {
		return fmt.Errorf("complete passkey registration attempt: create account: %w", err)
	}
	amrValue := joinAMR([]amr.Value{amr.WebAuthn})
	if _, err := s.dialect.completeLoginAttempt(ctx, tx, attemptID, accountID, amrValue, codeHash, codeExpiresAt); err != nil {
		return fmt.Errorf("complete passkey registration attempt: complete attempt: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("complete passkey registration attempt: commit: %w", err)
	}
	return nil
}

func (s *SQLStore) RedeemLoginCode(ctx context.Context, codeHash string, family RefreshFamily, tok SessionRefreshToken) (LoginAttempt, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: begin transaction: %w", err)
	}
	defer tx.Rollback()
	nowMs := time.Now().UnixMilli()
	attempt, err := s.dialect.consumeLoginAttemptCode(ctx, tx, codeHash, nowMs)
	if err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: consume: %w", err)
	}
	if attempt.AccountID == uuid.Nil {
		return LoginAttempt{}, ErrNotFound
	}
	family.AccountID = attempt.AccountID
	if err := s.dialect.ensureAccount(ctx, tx, attempt.AccountID, nowMs); err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: ensure account: %w", err)
	}
	if err := s.dialect.touchAccount(ctx, tx, attempt.AccountID, nowMs); err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: touch account: %w", err)
	}
	if err := s.insertSessionFamilyToken(ctx, tx, family, tok); err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: insert session: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return LoginAttempt{}, fmt.Errorf("redeem login code: commit: %w", err)
	}
	return attempt, nil
}

func (s *SQLStore) CreateLinkAttempt(ctx context.Context, a LinkAttempt) error {
	now := time.Now().UnixMilli()
	_ = s.dialect.deleteExpiredLinkAttempts(ctx, now)
	if err := s.dialect.insertLinkAttempt(ctx, a); err != nil {
		return fmt.Errorf("create link attempt: %w", err)
	}
	return nil
}

func (s *SQLStore) ConsumeOIDCLinkAttempt(ctx context.Context, state string, nowMs int64) (LinkAttempt, error) {
	a, err := s.dialect.consumeOIDCLinkAttemptByState(ctx, state, nowMs)
	if err != nil {
		return LinkAttempt{}, fmt.Errorf("consume OIDC link attempt: %w", err)
	}
	return a, nil
}

func (s *SQLStore) VerifyOIDCLinkAttempt(ctx context.Context, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (LinkAttempt, error) {
	a, err := s.dialect.verifyOIDCLinkAttempt(ctx, id, kind, issuer, sub, verifiedAt, expiresAt)
	if err != nil {
		return LinkAttempt{}, fmt.Errorf("verify OIDC link attempt: %w", err)
	}
	return a, nil
}

func (s *SQLStore) CompleteOIDCLinkAttempt(ctx context.Context, id, accountID, methodID uuid.UUID, nowMs int64) (AuthMethod, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: begin transaction: %w", err)
	}
	defer tx.Rollback()
	attempt, err := s.dialect.completeOIDCLinkAttempt(ctx, tx, id, accountID, nowMs)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: claim attempt: %w", err)
	}
	n, err := s.dialect.insertOIDCMethodIfAbsent(ctx, tx, accountID, methodID, attempt.OIDCKind, attempt.OIDCIssuer, attempt.OIDCSub, nowMs)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: insert method: %w", err)
	}
	var method AuthMethod
	if n > 0 {
		lastUsed := nowMs
		method = AuthMethod{
			ID: methodID, AccountID: accountID, Kind: attempt.OIDCKind,
			Issuer: attempt.OIDCIssuer, Sub: attempt.OIDCSub,
			CreatedAt: nowMs, LastUsedAt: &lastUsed,
		}
	} else {
		existing, err := s.dialect.authMethodByIssuerSub(ctx, tx, attempt.OIDCIssuer, attempt.OIDCSub)
		if err != nil {
			return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: lookup identity: %w", err)
		}
		if existing.AccountID != accountID {
			return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: %w", ErrConflict)
		}
		if err := s.dialect.updateAuthMethodLastUsed(ctx, tx, existing.ID, nowMs); err != nil {
			return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: update last used: %w", err)
		}
		lastUsed := nowMs
		existing.LastUsedAt = &lastUsed
		method = existing
	}
	if err := tx.Commit(); err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link attempt: commit: %w", err)
	}
	return method, nil
}

func (s *SQLStore) ConsumePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, nowMs int64) (LinkAttempt, error) {
	a, err := s.dialect.consumePasskeyLinkAttempt(ctx, id, accountID, nowMs)
	if err != nil {
		return LinkAttempt{}, fmt.Errorf("consume passkey link attempt: %w", err)
	}
	return a, nil
}

func (s *SQLStore) CompletePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, cred StoredCredential, nowMs int64) (AuthMethod, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete passkey link attempt: begin transaction: %w", err)
	}
	defer tx.Rollback()
	if _, err := s.dialect.completePasskeyLinkAttempt(ctx, tx, id, accountID, nowMs); err != nil {
		return AuthMethod{}, fmt.Errorf("complete passkey link attempt: complete attempt: %w", err)
	}
	n, err := s.dialect.insertPasskeyIfAbsent(ctx, tx, accountID, cred, nowMs)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete passkey link attempt: insert method: %w", err)
	}
	if n == 0 {
		return AuthMethod{}, ErrConflict
	}
	if err := tx.Commit(); err != nil {
		return AuthMethod{}, fmt.Errorf("complete passkey link attempt: commit: %w", err)
	}
	lastUsed := nowMs
	return AuthMethod{
		ID: cred.MethodID, AccountID: accountID, Kind: "passkey",
		BackupEligible: cred.BackupEligible, BackupState: cred.BackupState,
		CreatedAt: nowMs, LastUsedAt: &lastUsed,
	}, nil
}
