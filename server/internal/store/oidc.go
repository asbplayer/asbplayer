package store

import (
	"context"

	"github.com/google/uuid"
)

// OIDCStore persists short-lived OIDC/OAuth2 login and linking attempts.
type OIDCStore interface {
	CreateLoginAttempt(ctx context.Context, attempt LoginAttempt) error
	ConsumeOIDCLoginAttempt(ctx context.Context, state string, nowMs int64) (LoginAttempt, error)
	CompleteOIDCLoginAttempt(ctx context.Context, attemptID, newAccountID, methodID uuid.UUID, kind, issuer, sub, codeHash string, codeExpiresAt, nowMs int64) (uuid.UUID, error)

	CreateLinkAttempt(ctx context.Context, attempt LinkAttempt) error
	ConsumeOIDCLinkAttempt(ctx context.Context, state string, nowMs int64) (LinkAttempt, error)
	VerifyOIDCLinkAttempt(ctx context.Context, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (LinkAttempt, error)
	CompleteOIDCLinkAttempt(ctx context.Context, id, accountID, methodID uuid.UUID, nowMs int64) (AuthMethod, error)
}

var _ OIDCStore = (*SQLStore)(nil)
