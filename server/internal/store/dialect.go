package store

import (
	"context"
	"database/sql"

	"github.com/google/uuid"
)

// sqlDialect is the database-specific query layer. OpenPostgres picks the
// implementation once. A new SQL database adds its own adapter and Open
// constructor. Shared SQLStore methods contain no dialect branches.
type sqlDialect interface {
	createLoginFlow(ctx context.Context, f LoginFlow) error
	loginFlowByID(ctx context.Context, tx *sql.Tx, id uuid.UUID) (LoginFlow, error)
	pendingLoginFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, nowMs int64) (LoginFlow, error)
	loginFlowByCodeHash(ctx context.Context, tx *sql.Tx, codeHash string) (LoginFlow, error)
	completeLoginFlow(ctx context.Context, tx *sql.Tx, id, userID uuid.UUID, amr, codeHash string, nowMs int64) (int64, error)
	consumeLoginFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, codeHash string, userID uuid.UUID, nowMs int64) (int64, error)
	ensureAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, nowMs int64) error
	touchAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, nowMs int64) error
	lockAccountForAuthMethods(ctx context.Context, tx *sql.Tx, accountID uuid.UUID) error
	lockRefreshFamily(ctx context.Context, tx *sql.Tx, familyID uuid.UUID) error
	insertRefreshFamily(ctx context.Context, tx *sql.Tx, fam RefreshFamily) error
	insertSessionRefreshToken(ctx context.Context, tx *sql.Tx, tok SessionRefreshToken) error
	sessionTokenByHash(ctx context.Context, tx *sql.Tx, hash string) (SessionRefreshToken, error)
	sessionTokenByID(ctx context.Context, tx *sql.Tx, id uuid.UUID) (SessionRefreshToken, error)
	refreshFamily(ctx context.Context, tx *sql.Tx, id uuid.UUID) (RefreshFamily, error)
	spendSessionRefreshToken(ctx context.Context, tx *sql.Tx, oldID, nextID uuid.UUID, graceUntil, nowMs int64) (int64, error)
	replaceSessionRefreshSuccessor(ctx context.Context, tx *sql.Tx, oldID, expectedSuccessorID, newSuccessorID uuid.UUID) (int64, error)
	deleteUnusedSessionRefreshToken(ctx context.Context, tx *sql.Tx, id uuid.UUID) (int64, error)
	deleteUsedSessionRefreshTokens(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, cutoffMs int64) (int64, error)
	updateRefreshFamilyExpires(ctx context.Context, tx *sql.Tx, id uuid.UUID, expiresAt int64) error
	revokeRefreshFamily(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, nowMs int64) error
	revokeAccountRefreshFamilies(ctx context.Context, accountID uuid.UUID, nowMs int64) error

	createPasskeyAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, cred StoredCredential, nowMs int64) error
	insertPasskeyIfAbsent(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, cred StoredCredential, nowMs int64) (int64, error)
	passkeyCredentialByID(ctx context.Context, credentialID string) (StoredCredential, error)
	passkeyCredentials(ctx context.Context, accountID uuid.UUID) ([]StoredCredential, error)
	updatePasskeyLogin(ctx context.Context, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64) error
	listAuthMethods(ctx context.Context, accountID uuid.UUID) ([]AuthMethod, error)
	authMethodByIDForAccount(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID) (AuthMethod, error)
	authMethodByIssuerSub(ctx context.Context, tx *sql.Tx, issuer, sub string) (AuthMethod, error)
	insertOIDCMethodIfAbsent(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID, kind, issuer, sub string, nowMs int64) (int64, error)
	updateAuthMethodLastUsed(ctx context.Context, tx *sql.Tx, id uuid.UUID, nowMs int64) error
	deleteAuthMethodIfNotLast(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID) (int64, error)
	insertOIDCFlow(ctx context.Context, flow OIDCFlow) error
	consumeOIDCFlowByState(ctx context.Context, tx *sql.Tx, state string, nowMs int64) (OIDCFlow, error)
	verifyOIDCFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (OIDCFlow, error)
	completeOIDCLink(ctx context.Context, tx *sql.Tx, id, accountID uuid.UUID, nowMs int64) (OIDCFlow, error)
	deleteOIDCFlow(ctx context.Context, id uuid.UUID) error
	deleteExpiredOIDCFlows(ctx context.Context, nowMs int64) error
	deleteExpiredWebauthnCeremonies(ctx context.Context, nowMs int64) error
	insertWebauthnCeremony(ctx context.Context, id uuid.UUID, kind CeremonyKind, authRequestID, userID uuid.UUID, payload string, expiresMs, nowMs int64) error
	consumeWebauthnCeremony(ctx context.Context, id uuid.UUID) (payload string, userID, authRequestID uuid.UUID, expiresMs int64, err error)

	getKeyState(ctx context.Context) (kid string, err error)
	insertKeyStateIfAbsent(ctx context.Context, kid string) (int64, error)
	updateKeyState(ctx context.Context, kid string) error
}

var _ sqlDialect = postgresDialect{}
