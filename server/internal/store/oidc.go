package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// OIDCFlow is the short-lived RP state for one login or link attempt.
type OIDCFlow struct {
	ID            uuid.UUID
	State         string
	Provider      string
	Nonce         string
	CodeVerifier  string
	RedirectURI   string
	Mode          FlowMode
	AuthRequestID uuid.UUID
	AccountID     uuid.UUID
	ConsumedAt    *int64
	VerifiedAt    *int64
	CompletedAt   *int64
	Kind          string
	Issuer        string
	Sub           string
	ExpiresAt     int64
	CreatedAt     int64
}

// OIDCStore persists OIDC RP flows and federated auth methods.
type OIDCStore interface {
	CreateOIDCFlow(ctx context.Context, flow OIDCFlow) error
	// ConsumeOIDCFlow claims the state once for an unexpired flow.
	ConsumeOIDCFlow(ctx context.Context, state string, nowMs int64) (OIDCFlow, error)
	// VerifyOIDCFlow records the verified identity so a link flow can be
	// completed later by the account that started it.
	VerifyOIDCFlow(ctx context.Context, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (OIDCFlow, error)
	// CompleteOIDCLink links the verified identity to the flow's account and
	// marks the flow completed, both in one transaction.
	CompleteOIDCLink(ctx context.Context, id, accountID, methodID uuid.UUID, nowMs int64) (AuthMethod, error)
	DeleteOIDCFlow(ctx context.Context, id uuid.UUID) error
	// ResolveOIDCIdentity returns the account owning issuer+sub or creates a
	// new account with that identity as its first method.
	ResolveOIDCIdentity(ctx context.Context, newAccountID, methodID uuid.UUID, kind, issuer, sub string, nowMs int64) (uuid.UUID, error)
}

func (s *SQLStore) CreateOIDCFlow(ctx context.Context, flow OIDCFlow) error {
	_ = s.dialect.deleteExpiredOIDCFlows(ctx, time.Now().UnixMilli())
	if err := s.dialect.insertOIDCFlow(ctx, flow); err != nil {
		return fmt.Errorf("create OIDC flow: %w", err)
	}
	return nil
}

func (s *SQLStore) ConsumeOIDCFlow(ctx context.Context, state string, nowMs int64) (OIDCFlow, error) {
	flow, err := s.dialect.consumeOIDCFlowByState(ctx, nil, state, nowMs)
	if err != nil {
		return OIDCFlow{}, fmt.Errorf("consume OIDC flow: %w", err)
	}
	return flow, nil
}

func (s *SQLStore) VerifyOIDCFlow(ctx context.Context, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (OIDCFlow, error) {
	flow, err := s.dialect.verifyOIDCFlow(ctx, nil, id, kind, issuer, sub, verifiedAt, expiresAt)
	if err != nil {
		return OIDCFlow{}, fmt.Errorf("verify OIDC flow: %w", err)
	}
	return flow, nil
}

func (s *SQLStore) CompleteOIDCLink(ctx context.Context, id, accountID, methodID uuid.UUID, nowMs int64) (AuthMethod, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link: begin transaction: %w", err)
	}
	defer tx.Rollback()
	flow, err := s.dialect.completeOIDCLink(ctx, tx, id, accountID, nowMs)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link: claim flow: %w", err)
	}
	n, err := s.dialect.insertOIDCMethodIfAbsent(ctx, tx, accountID, methodID, flow.Kind, flow.Issuer, flow.Sub, nowMs)
	if err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link: insert method: %w", err)
	}
	var method AuthMethod
	if n > 0 {
		lastUsed := nowMs
		method = AuthMethod{
			ID: methodID, AccountID: accountID, Kind: flow.Kind, Issuer: flow.Issuer, Sub: flow.Sub,
			CreatedAt: nowMs, LastUsedAt: &lastUsed,
		}
	} else {
		existing, err := s.dialect.authMethodByIssuerSub(ctx, tx, flow.Issuer, flow.Sub)
		if err != nil {
			return AuthMethod{}, fmt.Errorf("complete OIDC link: lookup identity: %w", err)
		}
		if existing.AccountID != accountID {
			return AuthMethod{}, fmt.Errorf("complete OIDC link: %w", ErrConflict)
		}
		if err := s.dialect.updateAuthMethodLastUsed(ctx, tx, existing.ID, nowMs); err != nil {
			return AuthMethod{}, fmt.Errorf("complete OIDC link: update last used: %w", err)
		}
		lastUsed := nowMs
		existing.LastUsedAt = &lastUsed
		method = existing
	}
	if err := tx.Commit(); err != nil {
		return AuthMethod{}, fmt.Errorf("complete OIDC link: commit: %w", err)
	}
	return method, nil
}

func (s *SQLStore) DeleteOIDCFlow(ctx context.Context, id uuid.UUID) error {
	if err := s.dialect.deleteOIDCFlow(ctx, id); err != nil {
		return fmt.Errorf("delete OIDC flow: %w", err)
	}
	return nil
}

func (s *SQLStore) ResolveOIDCIdentity(ctx context.Context, newAccountID, methodID uuid.UUID, kind, issuer, sub string, nowMs int64) (uuid.UUID, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return uuid.Nil, fmt.Errorf("resolve OIDC identity: begin transaction: %w", err)
	}
	defer tx.Rollback()
	existing, err := s.dialect.authMethodByIssuerSub(ctx, tx, issuer, sub)
	if err == nil {
		if err := s.dialect.updateAuthMethodLastUsed(ctx, tx, existing.ID, nowMs); err != nil {
			return uuid.Nil, fmt.Errorf("resolve OIDC identity: update last used: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return uuid.Nil, fmt.Errorf("resolve OIDC identity: commit: %w", err)
		}
		return existing.AccountID, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return uuid.Nil, fmt.Errorf("resolve OIDC identity: lookup: %w", err)
	}
	if err := s.dialect.ensureAccount(ctx, tx, newAccountID, nowMs); err != nil {
		return uuid.Nil, fmt.Errorf("resolve OIDC identity: ensure account: %w", err)
	}
	n, err := s.dialect.insertOIDCMethodIfAbsent(ctx, tx, newAccountID, methodID, kind, issuer, sub, nowMs)
	if err != nil {
		return uuid.Nil, fmt.Errorf("resolve OIDC identity: insert method: %w", err)
	}
	if n == 0 {
		_ = tx.Rollback()
		existing, err := s.dialect.authMethodByIssuerSub(ctx, nil, issuer, sub)
		if err != nil {
			return uuid.Nil, fmt.Errorf("resolve OIDC identity: lookup concurrent method: %w", err)
		}
		return existing.AccountID, nil
	}
	if err := tx.Commit(); err != nil {
		return uuid.Nil, fmt.Errorf("resolve OIDC identity: commit: %w", err)
	}
	return newAccountID, nil
}

var _ OIDCStore = (*SQLStore)(nil)
