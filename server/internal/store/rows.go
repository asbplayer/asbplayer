package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"

	"github.com/google/uuid"
)

func buildLoginFlow(id, clientID, redirectURI, state, codeChallenge, mode, userID, amr, scopes, scopeMode string, codeHash sql.NullString, expiresAt int64, consumedAt sql.NullInt64, createdAt int64) (LoginFlow, error) {
	flowID, err := parseRequiredUUID(id)
	if err != nil {
		return LoginFlow{}, err
	}
	ownerID, err := parseOptionalUUID(userID)
	if err != nil {
		return LoginFlow{}, err
	}
	flowMode, err := parseFlowMode(mode)
	if err != nil {
		return LoginFlow{}, err
	}
	flowScopeMode, err := parseScopeMode(scopeMode)
	if err != nil {
		return LoginFlow{}, err
	}
	return LoginFlow{
		ID: flowID, ClientID: clientID, RedirectURI: redirectURI, State: state,
		CodeChallenge: codeChallenge, Mode: flowMode, UserID: ownerID,
		AMR: splitAMR(amr), Scopes: splitSpace(scopes), ScopeMode: flowScopeMode, CodeHash: strPtr(codeHash),
		ExpiresAt: expiresAt, ConsumedAt: intPtr(consumedAt), CreatedAt: createdAt,
	}, nil
}

func buildSessionRefreshToken(id, familyID, tokenHash string, createdAt, expiresAt int64, usedAt sql.NullInt64, replacedBy sql.NullString, graceUntil sql.NullInt64) (SessionRefreshToken, error) {
	tokenID, err := parseRequiredUUID(id)
	if err != nil {
		return SessionRefreshToken{}, err
	}
	ownerFamilyID, err := parseRequiredUUID(familyID)
	if err != nil {
		return SessionRefreshToken{}, err
	}
	successor, err := parseOptionalUUIDPtr(replacedBy)
	if err != nil {
		return SessionRefreshToken{}, err
	}
	return SessionRefreshToken{
		ID: tokenID, FamilyID: ownerFamilyID, TokenHash: tokenHash, CreatedAt: createdAt,
		ExpiresAt: expiresAt, UsedAt: intPtr(usedAt), ReplacedBy: successor,
		GraceUntil: intPtr(graceUntil),
	}, nil
}

func buildRefreshFamily(id, accountID, clientID, amr, scope, scopeMode string, createdAt, expiresAt int64, revokedAt sql.NullInt64) (RefreshFamily, error) {
	familyID, err := parseRequiredUUID(id)
	if err != nil {
		return RefreshFamily{}, err
	}
	ownerID, err := parseRequiredUUID(accountID)
	if err != nil {
		return RefreshFamily{}, err
	}
	mode, err := parseScopeMode(scopeMode)
	if err != nil {
		return RefreshFamily{}, err
	}
	return RefreshFamily{
		ID: familyID, AccountID: ownerID, ClientID: clientID, AMR: splitAMR(amr), Scope: scope, ScopeMode: mode,
		CreatedAt: createdAt, ExpiresAt: expiresAt, RevokedAt: intPtr(revokedAt),
	}, nil
}

func decodePublicKey(v sql.NullString) []byte {
	if !v.Valid {
		return nil
	}
	decoded, err := base64.StdEncoding.DecodeString(v.String)
	if err == nil {
		return decoded
	}
	return []byte(v.String)
}

func buildStoredCredential(methodID, accountID, credentialID string, publicKey sql.NullString, signCount, backupEligible, backupState sql.NullInt64, transports string) (StoredCredential, error) {
	id, err := parseRequiredUUID(methodID)
	if err != nil {
		return StoredCredential{}, err
	}
	ownerID, err := parseRequiredUUID(accountID)
	if err != nil {
		return StoredCredential{}, err
	}
	return StoredCredential{
		MethodID: id, AccountID: ownerID, CredentialID: credentialID,
		PublicKey: decodePublicKey(publicKey), SignCount: uint32(signCount.Int64),
		BackupEligible: int64ToBool(backupEligible), BackupState: int64ToBool(backupState),
		Transports: transports,
	}, nil
}

func buildAuthMethod(id, accountID, kind string, backupEligible, backupState sql.NullInt64, issuer, sub string, createdAt int64, lastUsedAt sql.NullInt64) (AuthMethod, error) {
	methodID, err := parseRequiredUUID(id)
	if err != nil {
		return AuthMethod{}, err
	}
	ownerID, err := parseRequiredUUID(accountID)
	if err != nil {
		return AuthMethod{}, err
	}
	return AuthMethod{
		ID: methodID, AccountID: ownerID, Kind: kind,
		BackupEligible: int64ToBool(backupEligible), BackupState: int64ToBool(backupState),
		Issuer: issuer, Sub: sub,
		CreatedAt: createdAt, LastUsedAt: intPtr(lastUsedAt),
	}, nil
}

func buildOIDCFlow(id, state, provider, nonce, codeVerifier, redirectURI, mode, authRequestID, accountID string, consumedAt, verifiedAt, completedAt sql.NullInt64, kind, issuer, sub string, expiresAt, createdAt int64) (OIDCFlow, error) {
	flowID, err := parseRequiredUUID(id)
	if err != nil {
		return OIDCFlow{}, err
	}
	requestID, err := parseOptionalUUID(authRequestID)
	if err != nil {
		return OIDCFlow{}, err
	}
	ownerID, err := parseOptionalUUID(accountID)
	if err != nil {
		return OIDCFlow{}, err
	}
	flowMode, err := parseFlowMode(mode)
	if err != nil {
		return OIDCFlow{}, err
	}
	return OIDCFlow{
		ID: flowID, State: state, Provider: provider, Nonce: nonce,
		CodeVerifier: codeVerifier, RedirectURI: redirectURI, Mode: flowMode,
		AuthRequestID: requestID, AccountID: ownerID,
		ConsumedAt: intPtr(consumedAt), VerifiedAt: intPtr(verifiedAt),
		CompletedAt: intPtr(completedAt), Kind: kind, Issuer: issuer, Sub: sub,
		ExpiresAt: expiresAt, CreatedAt: createdAt,
	}, nil
}

func lockRow(ctx context.Context, tx *sql.Tx, query string, id uuid.UUID) error {
	var found string
	err := tx.QueryRowContext(ctx, query, id.String()).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}
