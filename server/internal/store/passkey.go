package store

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/google/uuid"
)

// StoredCredential is a persisted passkey credential (auth_method row).
type StoredCredential struct {
	MethodID       uuid.UUID
	AccountID      uuid.UUID
	CredentialID   string // base64url of the raw credential ID
	PublicKey      []byte // COSE-encoded public key
	SignCount      uint32
	BackupEligible bool
	BackupState    bool
	Transports     string // comma-joined
}

// PasskeyStore is implemented by SQLStore.
type PasskeyStore interface {
	// PasskeyCredentialByID loads a credential by its base64url credential ID.
	PasskeyCredentialByID(ctx context.Context, credentialID string) (StoredCredential, error)
	// PasskeyCredentials lists an account's passkey credentials.
	PasskeyCredentials(ctx context.Context, accountID uuid.UUID) ([]StoredCredential, error)

	CreateLoginAttempt(ctx context.Context, attempt LoginAttempt) error
	ConsumePasskeyLoginAttempt(ctx context.Context, id uuid.UUID, operation string, nowMs int64) (LoginAttempt, error)
	CompletePasskeyLoginAttempt(ctx context.Context, attemptID, accountID uuid.UUID, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64, codeHash string, codeExpiresAt int64) error
	CompletePasskeyRegistrationAttempt(ctx context.Context, attemptID, accountID uuid.UUID, cred StoredCredential, codeHash string, codeExpiresAt, nowMs int64) error

	CreateLinkAttempt(ctx context.Context, attempt LinkAttempt) error
	ConsumePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, nowMs int64) (LinkAttempt, error)
	CompletePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, cred StoredCredential, nowMs int64) (AuthMethod, error)
}

func boolToInt64(b bool) int64 {
	if b {
		return 1
	}
	return 0
}

func int64ToBool(v sql.NullInt64) bool { return v.Valid && v.Int64 != 0 }

func (s *SQLStore) PasskeyCredentialByID(ctx context.Context, credentialID string) (StoredCredential, error) {
	cred, err := s.dialect.passkeyCredentialByID(ctx, credentialID)
	if err != nil {
		return StoredCredential{}, fmt.Errorf("get passkey credential: %w", err)
	}
	return cred, nil
}

func (s *SQLStore) PasskeyCredentials(ctx context.Context, accountID uuid.UUID) ([]StoredCredential, error) {
	creds, err := s.dialect.passkeyCredentials(ctx, accountID)
	if err != nil {
		return nil, fmt.Errorf("list passkey credentials: %w", err)
	}
	return creds, nil
}

var _ PasskeyStore = (*SQLStore)(nil)
