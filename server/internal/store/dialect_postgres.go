package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/store/pgdb"
)

type postgresDialect struct {
	db *sql.DB
}

func (d postgresDialect) q(tx *sql.Tx) *pgdb.Queries {
	if tx != nil {
		return pgdb.New(tx)
	}
	return pgdb.New(d.db)
}

func flowFromPg(r pgdb.LoginFlow) (LoginFlow, error) {
	return buildLoginFlow(r.ID, r.ClientID, r.RedirectUri, r.State, r.CodeChallenge, r.Mode, r.UserID, r.Amr, r.Scopes, r.ScopeMode, r.CodeHash, r.ExpiresAt, r.ConsumedAt, r.CreatedAt)
}

func tokenFromPg(t pgdb.SessionRefreshToken) (SessionRefreshToken, error) {
	return buildSessionRefreshToken(t.ID, t.FamilyID, t.TokenHash, t.CreatedAt, t.ExpiresAt, t.UsedAt, t.ReplacedBy, t.GraceUntil)
}

func familyFromPg(f pgdb.RefreshFamily) (RefreshFamily, error) {
	return buildRefreshFamily(f.ID, f.AccountID, f.ClientID, f.Amr, f.Scope, f.ScopeMode, f.CreatedAt, f.ExpiresAt, f.RevokedAt)
}

func credFromPg(m pgdb.AuthMethod) (StoredCredential, error) {
	return buildStoredCredential(m.ID, m.AccountID, m.PasskeyCredentialID.String, m.PasskeyPublicKey, m.PasskeySignCount, m.PasskeyBackupEligible, m.PasskeyBackupState, m.PasskeyTransports.String)
}

func authMethodFromPg(m pgdb.AuthMethod) (AuthMethod, error) {
	return buildAuthMethod(m.ID, m.AccountID, m.Kind, m.PasskeyBackupEligible, m.PasskeyBackupState, m.IdentityIssuer.String, m.IdentitySub.String, m.CreatedAt, m.LastUsedAt)
}

func oidcFlowFromPg(f pgdb.OidcFlow) (OIDCFlow, error) {
	return buildOIDCFlow(f.ID, f.State, f.Provider, f.Nonce, f.CodeVerifier, f.RedirectUri, f.Mode, f.AuthRequestID, f.AccountID, f.ConsumedAt, f.VerifiedAt, f.CompletedAt, f.Kind, f.Issuer, f.Sub, f.ExpiresAt, f.CreatedAt)
}

func (d postgresDialect) createLoginFlow(ctx context.Context, f LoginFlow) error {
	return d.q(nil).InsertLoginFlow(ctx, pgdb.InsertLoginFlowParams{
		ID: f.ID.String(), ClientID: f.ClientID, RedirectUri: f.RedirectURI, State: f.State,
		CodeChallenge: f.CodeChallenge, Mode: string(f.Mode), UserID: optionalUUIDString(f.UserID), Amr: joinAMR(f.AMR), ScopeMode: string(f.ScopeMode),
		Scopes: joinSpace(f.Scopes), CodeHash: nullStr(f.CodeHash), ExpiresAt: f.ExpiresAt,
		ConsumedAt: nullInt(f.ConsumedAt), CreatedAt: f.CreatedAt,
	})
}

func (d postgresDialect) loginFlowByID(ctx context.Context, tx *sql.Tx, id uuid.UUID) (LoginFlow, error) {
	r, err := d.q(tx).GetLoginFlowByID(ctx, id.String())
	if errors.Is(err, sql.ErrNoRows) {
		return LoginFlow{}, ErrNotFound
	}
	if err != nil {
		return LoginFlow{}, err
	}
	flow, err := flowFromPg(r)
	if err != nil {
		return LoginFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) pendingLoginFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, nowMs int64) (LoginFlow, error) {
	r, err := d.q(tx).GetPendingLoginFlow(ctx, pgdb.GetPendingLoginFlowParams{
		ID: id.String(), NowMs: nowMs,
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LoginFlow{}, ErrNotFound
	}
	if err != nil {
		return LoginFlow{}, err
	}
	flow, err := flowFromPg(r)
	if err != nil {
		return LoginFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) loginFlowByCodeHash(ctx context.Context, tx *sql.Tx, codeHash string) (LoginFlow, error) {
	r, err := d.q(tx).GetLoginFlowByCodeHash(ctx, nullStr(&codeHash))
	if errors.Is(err, sql.ErrNoRows) {
		return LoginFlow{}, ErrNotFound
	}
	if err != nil {
		return LoginFlow{}, err
	}
	flow, err := flowFromPg(r)
	if err != nil {
		return LoginFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) completeLoginFlow(ctx context.Context, tx *sql.Tx, id, userID uuid.UUID, amr, codeHash string, nowMs int64) (int64, error) {
	return d.q(tx).CompleteLoginFlow(ctx, pgdb.CompleteLoginFlowParams{
		UserID: userID.String(), Amr: amr, CodeHash: nullStr(&codeHash), ID: id.String(), NowMs: nowMs,
	})
}

func (d postgresDialect) consumeLoginFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, codeHash string, userID uuid.UUID, nowMs int64) (int64, error) {
	return d.q(tx).ConsumeLoginFlow(ctx, pgdb.ConsumeLoginFlowParams{
		ConsumedAt: nullInt(&nowMs), ID: id.String(), CodeHash: nullStr(&codeHash), UserID: userID.String(), NowMs: nowMs,
	})
}

func (d postgresDialect) ensureAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, nowMs int64) error {
	return d.q(tx).EnsureAccount(ctx, pgdb.EnsureAccountParams{ID: accountID.String(), CreatedAt: nowMs, LastActivityAt: nowMs})
}

func (d postgresDialect) touchAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, nowMs int64) error {
	_, err := d.q(tx).TouchAccount(ctx, pgdb.TouchAccountParams{LastActivityAt: nowMs, ID: accountID.String()})
	return err
}

func (d postgresDialect) lockAccountForAuthMethods(ctx context.Context, tx *sql.Tx, accountID uuid.UUID) error {
	return lockRow(ctx, tx, `SELECT id FROM account WHERE id = $1 FOR UPDATE`, accountID)
}

func (d postgresDialect) lockRefreshFamily(ctx context.Context, tx *sql.Tx, familyID uuid.UUID) error {
	return lockRow(ctx, tx, `SELECT id FROM refresh_family WHERE id = $1 FOR UPDATE`, familyID)
}

func (d postgresDialect) insertRefreshFamily(ctx context.Context, tx *sql.Tx, fam RefreshFamily) error {
	return d.q(tx).InsertRefreshFamily(ctx, pgdb.InsertRefreshFamilyParams{
		ID: fam.ID.String(), AccountID: fam.AccountID.String(), ClientID: fam.ClientID, Amr: joinAMR(fam.AMR), Scope: fam.Scope, ScopeMode: string(fam.ScopeMode),
		CreatedAt: fam.CreatedAt, ExpiresAt: fam.ExpiresAt, RevokedAt: nullInt(fam.RevokedAt),
	})
}

func (d postgresDialect) insertSessionRefreshToken(ctx context.Context, tx *sql.Tx, tok SessionRefreshToken) error {
	return d.q(tx).InsertSessionRefreshToken(ctx, pgdb.InsertSessionRefreshTokenParams{
		ID: tok.ID.String(), FamilyID: tok.FamilyID.String(), TokenHash: tok.TokenHash, CreatedAt: tok.CreatedAt,
		ExpiresAt: tok.ExpiresAt, UsedAt: nullInt(tok.UsedAt), ReplacedBy: nullUUIDPtr(tok.ReplacedBy),
		GraceUntil: nullInt(tok.GraceUntil),
	})
}

func (d postgresDialect) sessionTokenByHash(ctx context.Context, tx *sql.Tx, hash string) (SessionRefreshToken, error) {
	t, err := d.q(tx).GetSessionRefreshTokenByHash(ctx, hash)
	if errors.Is(err, sql.ErrNoRows) {
		return SessionRefreshToken{}, ErrNotFound
	}
	if err != nil {
		return SessionRefreshToken{}, err
	}
	tok, err := tokenFromPg(t)
	if err != nil {
		return SessionRefreshToken{}, err
	}
	return tok, nil
}

func (d postgresDialect) sessionTokenByID(ctx context.Context, tx *sql.Tx, id uuid.UUID) (SessionRefreshToken, error) {
	t, err := d.q(tx).GetSessionRefreshTokenByID(ctx, id.String())
	if errors.Is(err, sql.ErrNoRows) {
		return SessionRefreshToken{}, ErrNotFound
	}
	if err != nil {
		return SessionRefreshToken{}, err
	}
	tok, err := tokenFromPg(t)
	if err != nil {
		return SessionRefreshToken{}, err
	}
	return tok, nil
}

func (d postgresDialect) refreshFamily(ctx context.Context, tx *sql.Tx, id uuid.UUID) (RefreshFamily, error) {
	f, err := d.q(tx).GetRefreshFamily(ctx, id.String())
	if errors.Is(err, sql.ErrNoRows) {
		return RefreshFamily{}, ErrNotFound
	}
	if err != nil {
		return RefreshFamily{}, err
	}
	fam, err := familyFromPg(f)
	if err != nil {
		return RefreshFamily{}, err
	}
	return fam, nil
}

func (d postgresDialect) spendSessionRefreshToken(ctx context.Context, tx *sql.Tx, oldID, nextID uuid.UUID, graceUntil, nowMs int64) (int64, error) {
	return d.q(tx).SpendSessionRefreshToken(ctx, pgdb.SpendSessionRefreshTokenParams{
		UsedAt: nullInt(&nowMs), ReplacedBy: nullUUID(nextID), GraceUntil: nullInt(&graceUntil), ID: oldID.String(),
	})
}

func (d postgresDialect) replaceSessionRefreshSuccessor(ctx context.Context, tx *sql.Tx, oldID, expectedSuccessorID, newSuccessorID uuid.UUID) (int64, error) {
	return d.q(tx).ReplaceSessionRefreshSuccessor(ctx, pgdb.ReplaceSessionRefreshSuccessorParams{
		NewSuccessor: nullUUID(newSuccessorID), ID: oldID.String(), ExpectedSuccessor: nullUUID(expectedSuccessorID),
	})
}

func (d postgresDialect) deleteUnusedSessionRefreshToken(ctx context.Context, tx *sql.Tx, id uuid.UUID) (int64, error) {
	return d.q(tx).DeleteUnusedSessionRefreshToken(ctx, id.String())
}

func (d postgresDialect) updateRefreshFamilyExpires(ctx context.Context, tx *sql.Tx, id uuid.UUID, expiresAt int64) error {
	return d.q(tx).UpdateRefreshFamilyExpires(ctx, pgdb.UpdateRefreshFamilyExpiresParams{ExpiresAt: expiresAt, ID: id.String()})
}

func (d postgresDialect) revokeRefreshFamily(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, nowMs int64) error {
	return d.q(tx).RevokeRefreshFamily(ctx, pgdb.RevokeRefreshFamilyParams{
		RevokedAt: nullInt(&nowMs), ID: familyID.String(),
	})
}

func (d postgresDialect) revokeAccountRefreshFamilies(ctx context.Context, accountID uuid.UUID, nowMs int64) error {
	return d.q(nil).RevokeAccountRefreshFamilies(ctx, pgdb.RevokeAccountRefreshFamiliesParams{
		RevokedAt: nullInt(&nowMs), AccountID: accountID.String(),
	})
}

func (d postgresDialect) createPasskeyAccount(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, cred StoredCredential, nowMs int64) error {
	if err := d.q(tx).InsertAccount(ctx, pgdb.InsertAccountParams{ID: accountID.String(), CreatedAt: nowMs, LastActivityAt: nowMs}); err != nil {
		return err
	}
	return d.q(tx).InsertAuthMethod(ctx, pgdb.InsertAuthMethodParams{
		ID: cred.MethodID.String(), AccountID: accountID.String(), Kind: "passkey",
		CredentialID:   sql.NullString{String: cred.CredentialID, Valid: true},
		PublicKey:      sql.NullString{String: base64.StdEncoding.EncodeToString(cred.PublicKey), Valid: true},
		Alg:            sql.NullString{String: "ES256", Valid: true},
		SignCount:      sql.NullInt64{Int64: int64(cred.SignCount), Valid: true},
		BackupEligible: sql.NullInt64{Int64: boolToInt64(cred.BackupEligible), Valid: true},
		BackupState:    sql.NullInt64{Int64: boolToInt64(cred.BackupState), Valid: true},
		Transports:     sql.NullString{String: cred.Transports, Valid: true},
		CreatedAt:      nowMs, LastUsedAt: sql.NullInt64{Int64: nowMs, Valid: true},
	})
}

func (d postgresDialect) insertPasskeyIfAbsent(ctx context.Context, tx *sql.Tx, accountID uuid.UUID, cred StoredCredential, nowMs int64) (int64, error) {
	return d.q(tx).InsertPasskeyIfAbsent(ctx, pgdb.InsertPasskeyIfAbsentParams{
		ID: cred.MethodID.String(), AccountID: accountID.String(),
		CredentialID:   sql.NullString{String: cred.CredentialID, Valid: true},
		PublicKey:      sql.NullString{String: base64.StdEncoding.EncodeToString(cred.PublicKey), Valid: true},
		Alg:            sql.NullString{String: "ES256", Valid: true},
		SignCount:      sql.NullInt64{Int64: int64(cred.SignCount), Valid: true},
		BackupEligible: sql.NullInt64{Int64: boolToInt64(cred.BackupEligible), Valid: true},
		BackupState:    sql.NullInt64{Int64: boolToInt64(cred.BackupState), Valid: true},
		Transports:     sql.NullString{String: cred.Transports, Valid: true},
		CreatedAt:      nowMs, LastUsedAt: sql.NullInt64{Int64: nowMs, Valid: true},
	})
}

func (d postgresDialect) listAuthMethods(ctx context.Context, accountID uuid.UUID) ([]AuthMethod, error) {
	rows, err := d.q(nil).ListAuthMethodsByAccount(ctx, accountID.String())
	if err != nil {
		return nil, err
	}
	out := make([]AuthMethod, 0, len(rows))
	for _, r := range rows {
		m, err := authMethodFromPg(r)
		if err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}

func (d postgresDialect) authMethodByIDForAccount(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID) (AuthMethod, error) {
	m, err := d.q(tx).GetAuthMethodByIDForAccount(ctx, pgdb.GetAuthMethodByIDForAccountParams{
		ID: id.String(), AccountID: accountID.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return AuthMethod{}, ErrNotFound
	}
	if err != nil {
		return AuthMethod{}, err
	}
	authMethod, err := authMethodFromPg(m)
	if err != nil {
		return AuthMethod{}, err
	}
	return authMethod, nil
}

func (d postgresDialect) authMethodByIssuerSub(ctx context.Context, tx *sql.Tx, issuer, sub string) (AuthMethod, error) {
	m, err := d.q(tx).GetAuthMethodByIssuerSub(ctx, pgdb.GetAuthMethodByIssuerSubParams{
		Issuer: sql.NullString{String: issuer, Valid: true},
		Sub:    sql.NullString{String: sub, Valid: true},
	})
	if errors.Is(err, sql.ErrNoRows) {
		return AuthMethod{}, ErrNotFound
	}
	if err != nil {
		return AuthMethod{}, err
	}
	authMethod, err := authMethodFromPg(m)
	if err != nil {
		return AuthMethod{}, err
	}
	return authMethod, nil
}

func (d postgresDialect) insertOIDCMethodIfAbsent(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID, kind, issuer, sub string, nowMs int64) (int64, error) {
	return d.q(tx).InsertOIDCMethodIfAbsent(ctx, pgdb.InsertOIDCMethodIfAbsentParams{
		ID: id.String(), AccountID: accountID.String(), Kind: kind,
		Issuer: sql.NullString{String: issuer, Valid: true}, Sub: sql.NullString{String: sub, Valid: true},
		CreatedAt: nowMs, LastUsedAt: sql.NullInt64{Int64: nowMs, Valid: true},
	})
}

func (d postgresDialect) updateAuthMethodLastUsed(ctx context.Context, tx *sql.Tx, id uuid.UUID, nowMs int64) error {
	return d.q(tx).UpdateAuthMethodLastUsed(ctx, pgdb.UpdateAuthMethodLastUsedParams{
		LastUsedAt: sql.NullInt64{Int64: nowMs, Valid: true}, ID: id.String(),
	})
}

func (d postgresDialect) deleteAuthMethodIfNotLast(ctx context.Context, tx *sql.Tx, accountID, id uuid.UUID) (int64, error) {
	return d.q(tx).DeleteAuthMethodIfNotLast(ctx, pgdb.DeleteAuthMethodIfNotLastParams{
		ID: id.String(), AccountID: accountID.String(),
	})
}

func (d postgresDialect) insertOIDCFlow(ctx context.Context, flow OIDCFlow) error {
	return d.q(nil).InsertOIDCFlow(ctx, pgdb.InsertOIDCFlowParams{
		ID: flow.ID.String(), State: flow.State, Provider: flow.Provider, Nonce: flow.Nonce,
		CodeVerifier: flow.CodeVerifier, RedirectUri: flow.RedirectURI, Mode: string(flow.Mode),
		AuthRequestID: optionalUUIDString(flow.AuthRequestID), AccountID: optionalUUIDString(flow.AccountID),
		ExpiresAt: flow.ExpiresAt, CreatedAt: flow.CreatedAt,
	})
}

func (d postgresDialect) consumeOIDCFlowByState(ctx context.Context, tx *sql.Tx, state string, nowMs int64) (OIDCFlow, error) {
	f, err := d.q(tx).ConsumeOIDCFlowByState(ctx, pgdb.ConsumeOIDCFlowByStateParams{
		NowMs: nullInt(&nowMs), State: state,
	})
	if errors.Is(err, sql.ErrNoRows) {
		return OIDCFlow{}, ErrNotFound
	}
	if err != nil {
		return OIDCFlow{}, err
	}
	flow, err := oidcFlowFromPg(f)
	if err != nil {
		return OIDCFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) verifyOIDCFlow(ctx context.Context, tx *sql.Tx, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (OIDCFlow, error) {
	f, err := d.q(tx).VerifyOIDCFlow(ctx, pgdb.VerifyOIDCFlowParams{
		VerifiedAt: nullInt(&verifiedAt), Kind: kind, Issuer: issuer, Sub: sub, ExpiresAt: expiresAt, ID: id.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return OIDCFlow{}, ErrNotFound
	}
	if err != nil {
		return OIDCFlow{}, err
	}
	flow, err := oidcFlowFromPg(f)
	if err != nil {
		return OIDCFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) completeOIDCLink(ctx context.Context, tx *sql.Tx, id, accountID uuid.UUID, nowMs int64) (OIDCFlow, error) {
	f, err := d.q(tx).CompleteOIDCLink(ctx, pgdb.CompleteOIDCLinkParams{
		NowMs: nullInt(&nowMs), ID: id.String(), AccountID: accountID.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return OIDCFlow{}, ErrNotFound
	}
	if err != nil {
		return OIDCFlow{}, err
	}
	flow, err := oidcFlowFromPg(f)
	if err != nil {
		return OIDCFlow{}, err
	}
	return flow, nil
}

func (d postgresDialect) deleteOIDCFlow(ctx context.Context, id uuid.UUID) error {
	return d.q(nil).DeleteOIDCFlow(ctx, id.String())
}

func (d postgresDialect) deleteExpiredOIDCFlows(ctx context.Context, nowMs int64) error {
	return d.q(nil).DeleteExpiredOIDCFlows(ctx, nowMs)
}

func (d postgresDialect) passkeyCredentialByID(ctx context.Context, credentialID string) (StoredCredential, error) {
	m, err := d.q(nil).GetAuthMethodByCredentialID(ctx, sql.NullString{String: credentialID, Valid: true})
	if errors.Is(err, sql.ErrNoRows) {
		return StoredCredential{}, ErrNotFound
	}
	if err != nil {
		return StoredCredential{}, err
	}
	cred, err := credFromPg(m)
	if err != nil {
		return StoredCredential{}, err
	}
	return cred, nil
}

func (d postgresDialect) passkeyCredentials(ctx context.Context, accountID uuid.UUID) ([]StoredCredential, error) {
	rows, err := d.q(nil).ListAuthMethodsByAccount(ctx, accountID.String())
	if err != nil {
		return nil, err
	}
	out := []StoredCredential{}
	for _, r := range rows {
		if r.Kind == "passkey" {
			cred, err := credFromPg(r)
			if err != nil {
				return nil, err
			}
			out = append(out, cred)
		}
	}
	return out, nil
}

func (d postgresDialect) updatePasskeyLogin(ctx context.Context, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64) error {
	n, err := d.q(nil).UpdateAuthMethodLogin(ctx, pgdb.UpdateAuthMethodLoginParams{
		SignCount:      sql.NullInt64{Int64: int64(signCount), Valid: true},
		BackupEligible: sql.NullInt64{Int64: boolToInt64(backupEligible), Valid: true},
		BackupState:    sql.NullInt64{Int64: boolToInt64(backupState), Valid: true},
		LastUsedAt:     sql.NullInt64{Int64: lastUsedMs, Valid: true},
		CredentialID:   sql.NullString{String: credentialID, Valid: true},
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (d postgresDialect) deleteExpiredWebauthnCeremonies(ctx context.Context, nowMs int64) error {
	return d.q(nil).DeleteExpiredWebauthnCeremonies(ctx, nowMs)
}

func (d postgresDialect) insertWebauthnCeremony(ctx context.Context, id uuid.UUID, kind CeremonyKind, authRequestID, userID uuid.UUID, payload string, expiresMs, nowMs int64) error {
	return d.q(nil).InsertWebauthnCeremony(ctx, pgdb.InsertWebauthnCeremonyParams{
		ID: id.String(), Kind: string(kind), AuthRequestID: optionalUUIDString(authRequestID), UserID: optionalUUIDString(userID),
		Payload: payload, ExpiresAt: expiresMs, CreatedAt: nowMs,
	})
}

func (d postgresDialect) consumeWebauthnCeremony(ctx context.Context, id uuid.UUID) (string, uuid.UUID, uuid.UUID, int64, error) {
	r, err := d.q(nil).ConsumeWebauthnCeremony(ctx, id.String())
	if errors.Is(err, sql.ErrNoRows) {
		return "", uuid.Nil, uuid.Nil, 0, ErrNotFound
	}
	if err != nil {
		return "", uuid.Nil, uuid.Nil, 0, err
	}
	userID, err := parseOptionalUUID(r.UserID)
	if err != nil {
		return "", uuid.Nil, uuid.Nil, 0, err
	}
	authRequestID, err := parseOptionalUUID(r.AuthRequestID)
	if err != nil {
		return "", uuid.Nil, uuid.Nil, 0, err
	}
	return r.Payload, userID, authRequestID, r.ExpiresAt, nil
}

func (d postgresDialect) deleteUsedSessionRefreshTokens(ctx context.Context, tx *sql.Tx, familyID uuid.UUID, cutoffMs int64) (int64, error) {
	return d.q(tx).DeleteUsedSessionRefreshTokens(ctx, pgdb.DeleteUsedSessionRefreshTokensParams{
		FamilyID: familyID.String(), CutoffMs: sql.NullInt64{Int64: cutoffMs, Valid: true},
	})
}

func (d postgresDialect) getKeyState(ctx context.Context) (string, error) {
	kid, err := d.q(nil).GetKeyState(ctx)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return kid, nil
}

func (d postgresDialect) insertKeyStateIfAbsent(ctx context.Context, kid string) (int64, error) {
	return d.q(nil).InsertKeyStateIfAbsent(ctx, kid)
}

func (d postgresDialect) updateKeyState(ctx context.Context, kid string) error {
	return d.q(nil).UpdateKeyState(ctx, kid)
}
