package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

var (
	ErrConflict       = errors.New("store: conflict")
	ErrLastAuthMethod = errors.New("store: last auth method")
)

// AuthMethod is an auth_method row: either a passkey credential or an OIDC
// identity linked to an account.
type AuthMethod struct {
	ID             uuid.UUID
	AccountID      uuid.UUID
	Kind           string
	BackupEligible bool
	BackupState    bool
	Issuer         string
	Sub            string
	CreatedAt      int64
	LastUsedAt     *int64
}

// AccountStore manages auth methods attached to an account.
type AccountStore interface {
	ListAuthMethods(ctx context.Context, accountID uuid.UUID) ([]AuthMethod, error)
	AddPasskeyCredential(ctx context.Context, accountID uuid.UUID, cred StoredCredential) (AuthMethod, error)
	// DeleteAuthMethod removes one method. ErrLastAuthMethod means it is the
	// account's only remaining sign-in method.
	DeleteAuthMethod(ctx context.Context, accountID, methodID uuid.UUID) error
}

func (s *SQLStore) ListAuthMethods(ctx context.Context, accountID uuid.UUID) ([]AuthMethod, error) {
	methods, err := s.dialect.listAuthMethods(ctx, accountID)
	if err != nil {
		return nil, fmt.Errorf("list auth methods: %w", err)
	}
	return methods, nil
}

func (s *SQLStore) AddPasskeyCredential(ctx context.Context, accountID uuid.UUID, cred StoredCredential) (AuthMethod, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("add passkey credential: begin transaction: %w", err)
	}
	defer tx.Rollback()
	now := time.Now().UnixMilli()
	n, err := s.dialect.insertPasskeyIfAbsent(ctx, tx, accountID, cred, now)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("add passkey credential: insert: %w", err)
	}
	if n == 0 {
		return AuthMethod{}, ErrConflict
	}
	if err := tx.Commit(); err != nil {
		return AuthMethod{}, fmt.Errorf("add passkey credential: commit: %w", err)
	}
	lastUsed := now
	return AuthMethod{
		ID: cred.MethodID, AccountID: accountID, Kind: "passkey",
		BackupEligible: cred.BackupEligible, BackupState: cred.BackupState,
		CreatedAt: now, LastUsedAt: &lastUsed,
	}, nil
}

func (s *SQLStore) DeleteAuthMethod(ctx context.Context, accountID, methodID uuid.UUID) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("delete auth method: begin transaction: %w", err)
	}
	defer tx.Rollback()
	if err := s.dialect.lockAccountForAuthMethods(ctx, tx, accountID); err != nil {
		return fmt.Errorf("delete auth method: lock account: %w", err)
	}
	n, err := s.dialect.deleteAuthMethodIfNotLast(ctx, tx, accountID, methodID)
	if err != nil {
		return fmt.Errorf("delete auth method: delete: %w", err)
	}
	if n > 0 {
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("delete auth method: commit: %w", err)
		}
		return nil
	}
	// Nothing deleted: distinguish an unknown method from the last-method guard.
	if _, err := s.dialect.authMethodByIDForAccount(ctx, tx, accountID, methodID); err != nil {
		if errors.Is(err, ErrNotFound) {
			return ErrNotFound
		}
		return fmt.Errorf("delete auth method: lookup remaining method: %w", err)
	}
	return ErrLastAuthMethod
}

var (
	_ AccountStore = (*SQLStore)(nil)
)
