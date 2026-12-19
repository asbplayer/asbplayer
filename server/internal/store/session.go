package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
)

// RefreshFamily is a rotating refresh-token family for one account session.
type RefreshFamily struct {
	ID        uuid.UUID
	AccountID uuid.UUID
	ClientID  string
	AMR       []amr.Value
	Scope     string
	ScopeMode ScopeMode
	CreatedAt int64
	ExpiresAt int64
	RevokedAt *int64
}

// SessionRefreshToken is one opaque refresh token in a family.
type SessionRefreshToken struct {
	ID         uuid.UUID
	FamilyID   uuid.UUID
	TokenHash  string
	CreatedAt  int64
	ExpiresAt  int64
	UsedAt     *int64
	ReplacedBy *uuid.UUID
	GraceUntil *int64
}

// HashToken returns the stored form of an opaque token/code.
func HashToken(plaintext string) string {
	h := sha256.Sum256([]byte(plaintext))
	return base64.RawURLEncoding.EncodeToString(h[:])
}

// NewLoginCode generates a one-time authorization code.
func NewLoginCode() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b[:]), nil
}

type SessionRotateResult int

const (
	SessionRotateOK SessionRotateResult = iota
	SessionRotateConflict
	SessionRotateReused
	SessionRotateExpired
	SessionRotateRevoked
	SessionRotateNotFound
)

type SessionRotateOutcome struct {
	Result SessionRotateResult
}

// SessionStore is the persistence port for the session layer.
type SessionStore interface {
	GetLoginAttemptByCodeHash(ctx context.Context, codeHash string) (LoginAttempt, error)
	// RedeemLoginCode atomically consumes the login attempt's session code and
	// inserts the initial family and refresh token.
	RedeemLoginCode(ctx context.Context, codeHash string, family RefreshFamily, tok SessionRefreshToken) (LoginAttempt, error)
	SessionTokenByHash(ctx context.Context, hash string) (SessionRefreshToken, error)
	RefreshFamilyByID(ctx context.Context, id uuid.UUID) (RefreshFamily, error)
	RotateSessionRefresh(ctx context.Context, oldHash string, next SessionRefreshToken, graceUntil, pruneBeforeMs int64, now time.Time) (SessionRotateOutcome, error)
	RevokeRefreshFamily(ctx context.Context, familyID uuid.UUID, nowMs int64) error
	RevokeAccountRefreshFamilies(ctx context.Context, accountID uuid.UUID, nowMs int64) error
}

func joinSpace(v []string) string { return strings.Join(v, " ") }
func splitSpace(v string) []string {
	if v == "" {
		return nil
	}
	return strings.Split(v, " ")
}

func joinAMR(v []amr.Value) string {
	parts := make([]string, len(v))
	for i, method := range v {
		parts[i] = string(method)
	}
	return strings.Join(parts, " ")
}

func splitAMR(v string) []amr.Value {
	parts := splitSpace(v)
	if parts == nil {
		return nil
	}
	out := make([]amr.Value, len(parts))
	for i, method := range parts {
		out[i] = amr.Value(method)
	}
	return out
}

func (s *SQLStore) insertSessionFamilyToken(ctx context.Context, tx *sql.Tx, fam RefreshFamily, tok SessionRefreshToken) error {
	if err := s.dialect.insertRefreshFamily(ctx, tx, fam); err != nil {
		return fmt.Errorf("insert refresh family: %w", err)
	}
	if err := s.dialect.insertSessionRefreshToken(ctx, tx, tok); err != nil {
		return fmt.Errorf("insert session refresh token: %w", err)
	}
	return nil
}

func (s *SQLStore) SessionTokenByHash(ctx context.Context, hash string) (SessionRefreshToken, error) {
	return s.getSessionTokenByHash(ctx, nil, hash)
}

func (s *SQLStore) getSessionTokenByHash(ctx context.Context, tx *sql.Tx, hash string) (SessionRefreshToken, error) {
	tok, err := s.dialect.sessionTokenByHash(ctx, tx, hash)
	if err != nil {
		return SessionRefreshToken{}, fmt.Errorf("get session refresh token by hash: %w", err)
	}
	return tok, nil
}

func (s *SQLStore) getSessionTokenByID(ctx context.Context, tx *sql.Tx, id uuid.UUID) (SessionRefreshToken, error) {
	tok, err := s.dialect.sessionTokenByID(ctx, tx, id)
	if err != nil {
		return SessionRefreshToken{}, fmt.Errorf("get session refresh token by id: %w", err)
	}
	return tok, nil
}

func (s *SQLStore) RefreshFamilyByID(ctx context.Context, id uuid.UUID) (RefreshFamily, error) {
	fam, err := s.dialect.refreshFamily(ctx, nil, id)
	if err != nil {
		return RefreshFamily{}, fmt.Errorf("get refresh family: %w", err)
	}
	return fam, nil
}

func (s *SQLStore) RevokeAccountRefreshFamilies(ctx context.Context, accountID uuid.UUID, nowMs int64) error {
	if err := s.dialect.revokeAccountRefreshFamilies(ctx, accountID, nowMs); err != nil {
		return fmt.Errorf("revoke account families: %w", err)
	}
	return nil
}

func (s *SQLStore) RotateSessionRefresh(ctx context.Context, oldHash string, next SessionRefreshToken, graceUntil, pruneBeforeMs int64, now time.Time) (SessionRotateOutcome, error) {
	return s.rotateSessionOnce(ctx, oldHash, next, graceUntil, pruneBeforeMs, now)
}

func (s *SQLStore) pruneUsedRefreshTokens(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, cutoffMs int64) error {
	if _, err := s.dialect.deleteUsedSessionRefreshTokens(ctx, tx, familyID, cutoffMs); err != nil {
		return fmt.Errorf("prune used session refresh tokens: %w", err)
	}
	return nil
}

func (s *SQLStore) rotateSessionOnce(ctx context.Context, oldHash string, next SessionRefreshToken, graceUntil, pruneBeforeMs int64, now time.Time) (SessionRotateOutcome, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: begin transaction: %w", err)
	}
	defer tx.Rollback()

	old, err := s.getSessionTokenByHash(ctx, tx, oldHash)
	if errors.Is(err, ErrNotFound) {
		return SessionRotateOutcome{Result: SessionRotateNotFound}, nil
	}
	if err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: load token: %w", err)
	}
	if err := s.dialect.lockRefreshFamily(ctx, tx, old.FamilyID); err != nil {
		if errors.Is(err, ErrNotFound) {
			return SessionRotateOutcome{Result: SessionRotateNotFound}, nil
		}
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: lock family: %w", err)
	}
	// Re-read the token and family after taking the family lock so a concurrent
	// rotation or revocation cannot commit a successor behind our back.
	old, err = s.getSessionTokenByHash(ctx, tx, oldHash)
	if errors.Is(err, ErrNotFound) {
		return SessionRotateOutcome{Result: SessionRotateNotFound}, nil
	}
	if err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: reload token: %w", err)
	}
	fam, err := s.getSessionFamilyTx(ctx, tx, old.FamilyID)
	if err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: load family: %w", err)
	}
	nowMs := now.UnixMilli()
	if fam.RevokedAt != nil {
		return SessionRotateOutcome{Result: SessionRotateRevoked}, nil
	}
	if old.UsedAt != nil {
		if old.GraceUntil != nil && *old.GraceUntil > nowMs && old.ExpiresAt > nowMs && fam.ExpiresAt > nowMs && old.ReplacedBy != nil {
			succ, err := s.getSessionTokenByID(ctx, tx, *old.ReplacedBy)
			if errors.Is(err, ErrNotFound) {
				// A concurrent grace retry repointed and removed this successor.
				return SessionRotateOutcome{Result: SessionRotateConflict}, nil
			}
			if err != nil {
				return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: load successor: %w", err)
			}
			if succ.UsedAt == nil && succ.ExpiresAt > nowMs {
				if err := s.dialect.insertSessionRefreshToken(ctx, tx, next); err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: insert successor: %w", err)
				}
				n, err := s.dialect.replaceSessionRefreshSuccessor(ctx, tx, old.ID, succ.ID, next.ID)
				if err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: repoint successor: %w", err)
				}
				if n == 0 {
					return SessionRotateOutcome{Result: SessionRotateConflict}, nil
				}
				n, err = s.dialect.deleteUnusedSessionRefreshToken(ctx, tx, succ.ID)
				if err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: delete unused successor: %w", err)
				}
				if n == 0 {
					return SessionRotateOutcome{Result: SessionRotateConflict}, nil
				}
				if err := s.dialect.updateRefreshFamilyExpires(ctx, tx, old.FamilyID, next.ExpiresAt); err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: update family expiry: %w", err)
				}
				if err := s.dialect.touchAccount(ctx, tx, fam.AccountID, nowMs); err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: touch account: %w", err)
				}
				if err := s.pruneUsedRefreshTokens(ctx, tx, old.FamilyID, pruneBeforeMs); err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: %w", err)
				}
				if err := tx.Commit(); err != nil {
					return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: commit: %w", err)
				}
				return SessionRotateOutcome{Result: SessionRotateOK}, nil
			}
		}
		if err := s.revokeFamilyTx(ctx, tx, old.FamilyID, nowMs); err != nil {
			return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: revoke family: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: commit: %w", err)
		}
		return SessionRotateOutcome{Result: SessionRotateReused}, nil
	}
	if old.ExpiresAt <= nowMs || fam.ExpiresAt <= nowMs {
		return SessionRotateOutcome{Result: SessionRotateExpired}, nil
	}

	// Insert successor first (FK), then spend the old token.
	if err := s.dialect.insertSessionRefreshToken(ctx, tx, next); err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: insert successor: %w", err)
	}
	n, err := s.dialect.spendSessionRefreshToken(ctx, tx, old.ID, next.ID, graceUntil, nowMs)
	if err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: spend old token: %w", err)
	}
	if n == 0 {
		return SessionRotateOutcome{Result: SessionRotateConflict}, nil
	}
	if err := s.dialect.updateRefreshFamilyExpires(ctx, tx, old.FamilyID, next.ExpiresAt); err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: update family expiry: %w", err)
	}
	if err := s.dialect.touchAccount(ctx, tx, fam.AccountID, nowMs); err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: touch account: %w", err)
	}
	if err := s.pruneUsedRefreshTokens(ctx, tx, old.FamilyID, pruneBeforeMs); err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return SessionRotateOutcome{}, fmt.Errorf("rotate session refresh: commit: %w", err)
	}
	return SessionRotateOutcome{Result: SessionRotateOK}, nil
}

func (s *SQLStore) getSessionFamilyTx(ctx context.Context, tx *sql.Tx, id uuid.UUID) (RefreshFamily, error) {
	return s.dialect.refreshFamily(ctx, tx, id)
}

func (s *SQLStore) revokeFamilyTx(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, nowMs int64) error {
	if err := s.dialect.revokeRefreshFamily(ctx, tx, familyID, nowMs); err != nil {
		return fmt.Errorf("revoke refresh family: %w", err)
	}
	return nil
}

func (s *SQLStore) RevokeRefreshFamily(ctx context.Context, familyID uuid.UUID, nowMs int64) error {
	if err := s.dialect.revokeRefreshFamily(ctx, nil, familyID, nowMs); err != nil {
		return fmt.Errorf("revoke session family: %w", err)
	}
	return nil
}

var _ SessionStore = (*SQLStore)(nil)
