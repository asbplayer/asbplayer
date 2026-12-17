package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// CeremonyKind identifies what a WebAuthn ceremony will finish.
type CeremonyKind string

const (
	CeremonyKindPasskey     CeremonyKind = "passkey"
	CeremonyKindPasskeyLink CeremonyKind = "passkey_link"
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
	// CreatePasskeyAccount inserts the account and its first passkey
	// auth_method atomically. accountID is the WebAuthn user handle (UUID).
	CreatePasskeyAccount(ctx context.Context, accountID uuid.UUID, cred StoredCredential) error
	// PasskeyCredentialByID loads a credential by its base64url credential ID.
	PasskeyCredentialByID(ctx context.Context, credentialID string) (StoredCredential, error)
	// PasskeyCredentials lists an account's passkey credentials.
	PasskeyCredentials(ctx context.Context, accountID uuid.UUID) ([]StoredCredential, error)
	// UpdatePasskeyLogin records sign count, backup flags, and last use.
	UpdatePasskeyLogin(ctx context.Context, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64) error

	StoreWebauthnCeremony(ctx context.Context, id uuid.UUID, kind CeremonyKind, authRequestID, userID uuid.UUID, payload string, expiresMs int64) error
	ConsumeWebauthnCeremony(ctx context.Context, id uuid.UUID) (payload string, userID, authRequestID uuid.UUID, expiresMs int64, err error)
}

func boolToInt64(b bool) int64 {
	if b {
		return 1
	}
	return 0
}

func int64ToBool(v sql.NullInt64) bool { return v.Valid && v.Int64 != 0 }

func (s *SQLStore) CreatePasskeyAccount(ctx context.Context, accountID uuid.UUID, cred StoredCredential) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("create passkey account: begin transaction: %w", err)
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	if err := s.dialect.createPasskeyAccount(ctx, tx, accountID, cred, now); err != nil {
		return fmt.Errorf("create passkey account: insert: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("create passkey account: commit: %w", err)
	}
	return nil
}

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

func (s *SQLStore) UpdatePasskeyLogin(ctx context.Context, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64) error {
	if err := s.dialect.updatePasskeyLogin(ctx, credentialID, signCount, backupEligible, backupState, lastUsedMs); err != nil {
		return fmt.Errorf("update passkey login: %w", err)
	}
	return nil
}

func (s *SQLStore) StoreWebauthnCeremony(ctx context.Context, id uuid.UUID, kind CeremonyKind, authRequestID, userID uuid.UUID, payload string, expiresMs int64) error {
	now := time.Now().UnixMilli()
	// Opportunistic prune so abandoned ceremonies don't accumulate.
	_ = s.dialect.deleteExpiredWebauthnCeremonies(ctx, now)
	if err := s.dialect.insertWebauthnCeremony(ctx, id, kind, authRequestID, userID, payload, expiresMs, now); err != nil {
		return fmt.Errorf("store webauthn ceremony: %w", err)
	}
	return nil
}

func (s *SQLStore) ConsumeWebauthnCeremony(ctx context.Context, id uuid.UUID) (string, uuid.UUID, uuid.UUID, int64, error) {
	payload, userID, authRequestID, expiresMs, err := s.dialect.consumeWebauthnCeremony(ctx, id)
	if err != nil {
		return "", uuid.Nil, uuid.Nil, 0, fmt.Errorf("consume webauthn ceremony: %w", err)
	}
	return payload, userID, authRequestID, expiresMs, nil
}

var _ PasskeyStore = (*SQLStore)(nil)
