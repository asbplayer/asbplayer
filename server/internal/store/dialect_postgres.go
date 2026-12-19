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

func nullableString(s string) sql.NullString {
	if s == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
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

func loginAttemptFromPg(r pgdb.LoginAttempt) (LoginAttempt, error) {
	id, err := parseRequiredUUID(r.ID)
	if err != nil {
		return LoginAttempt{}, err
	}
	accountID, err := parseOptionalUUID(r.AccountID.String)
	if err != nil {
		return LoginAttempt{}, err
	}
	proposedAccountID, err := parseOptionalUUID(r.WebauthnProposedAccountID.String)
	if err != nil {
		return LoginAttempt{}, err
	}
	scopeMode, err := parseScopeMode(r.ScopeMode)
	if err != nil {
		return LoginAttempt{}, err
	}
	return LoginAttempt{
		ID: id, Method: r.Method, RedirectURI: r.RedirectUri, AppState: r.AppState,
		CodeChallenge: r.CodeChallenge, Scopes: splitSpace(r.Scopes), ScopeMode: scopeMode,
		ExpiresAt: r.ExpiresAt, CreatedAt: r.CreatedAt, AuthConsumedAt: intPtr(r.AuthConsumedAt),
		AccountID: accountID, AMR: splitAMR(r.Amr), CodeHash: strPtr(r.CodeHash),
		CodeExpiresAt: intPtr(r.CodeExpiresAt), CodeConsumedAt: intPtr(r.CodeConsumedAt),
		OIDCProvider: r.OidcProvider.String, OIDCState: r.OidcState.String, OIDCNonce: r.OidcNonce.String,
		OIDCCodeVerifier: r.OidcCodeVerifier.String, OIDCCallbackURI: r.OidcCallbackUri.String,
		WebAuthnOperation: r.WebauthnOperation.String, WebAuthnProposedAccountID: proposedAccountID,
		WebAuthnCeremonyPayload: r.WebauthnCeremonyPayload.String,
	}, nil
}

func linkAttemptFromPg(r pgdb.LinkAttempt) (LinkAttempt, error) {
	id, err := parseRequiredUUID(r.ID)
	if err != nil {
		return LinkAttempt{}, err
	}
	accountID, err := parseRequiredUUID(r.AccountID)
	if err != nil {
		return LinkAttempt{}, err
	}
	return LinkAttempt{
		ID: id, Method: r.Method, AccountID: accountID, ExpiresAt: r.ExpiresAt,
		CreatedAt: r.CreatedAt, AuthConsumedAt: intPtr(r.AuthConsumedAt), CompletedAt: intPtr(r.CompletedAt),
		OIDCProvider: r.OidcProvider.String, OIDCState: r.OidcState.String, OIDCNonce: r.OidcNonce.String,
		OIDCCodeVerifier: r.OidcCodeVerifier.String, OIDCCallbackURI: r.OidcCallbackUri.String,
		OIDCRedirectURI: r.OidcRedirectUri.String,
		OIDCVerifiedAt:  intPtr(r.OidcVerifiedAt), OIDCKind: r.OidcKind.String,
		OIDCIssuer: r.OidcIssuer.String, OIDCSub: r.OidcSub.String,
		WebAuthnCeremonyPayload: r.WebauthnCeremonyPayload.String,
	}, nil
}

func (d postgresDialect) insertLoginAttempt(ctx context.Context, a LoginAttempt) error {
	return d.q(nil).InsertLoginAttempt(ctx, pgdb.InsertLoginAttemptParams{
		ID: a.ID.String(), Method: a.Method, RedirectUri: a.RedirectURI, AppState: a.AppState,
		CodeChallenge: a.CodeChallenge, Scopes: joinSpace(a.Scopes), ScopeMode: string(a.ScopeMode),
		ExpiresAt: a.ExpiresAt, CreatedAt: a.CreatedAt, AuthConsumedAt: nullInt(a.AuthConsumedAt),
		AccountID: nullUUID(a.AccountID), Amr: joinAMR(a.AMR), CodeHash: nullStr(a.CodeHash),
		CodeExpiresAt: nullInt(a.CodeExpiresAt), CodeConsumedAt: nullInt(a.CodeConsumedAt),
		OidcProvider: nullableString(a.OIDCProvider), OidcState: nullableString(a.OIDCState),
		OidcNonce: nullableString(a.OIDCNonce), OidcCodeVerifier: nullableString(a.OIDCCodeVerifier),
		OidcCallbackUri: nullableString(a.OIDCCallbackURI), WebauthnOperation: nullableString(a.WebAuthnOperation),
		WebauthnProposedAccountID: nullUUID(a.WebAuthnProposedAccountID),
		WebauthnCeremonyPayload:   nullableString(a.WebAuthnCeremonyPayload),
	})
}

func (d postgresDialect) consumeOIDCLoginAttemptByState(ctx context.Context, state string, nowMs int64) (LoginAttempt, error) {
	r, err := d.q(nil).ConsumeOIDCLoginAttemptByState(ctx, pgdb.ConsumeOIDCLoginAttemptByStateParams{
		NowMs: nullInt(&nowMs), OidcState: nullableString(state),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LoginAttempt{}, ErrNotFound
	}
	if err != nil {
		return LoginAttempt{}, err
	}
	return loginAttemptFromPg(r)
}

func (d postgresDialect) consumePasskeyLoginAttempt(ctx context.Context, id uuid.UUID, operation string, nowMs int64) (LoginAttempt, error) {
	r, err := d.q(nil).ConsumePasskeyLoginAttempt(ctx, pgdb.ConsumePasskeyLoginAttemptParams{
		NowMs: nullInt(&nowMs), ID: id.String(), Operation: nullableString(operation),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LoginAttempt{}, ErrNotFound
	}
	if err != nil {
		return LoginAttempt{}, err
	}
	return loginAttemptFromPg(r)
}

func (d postgresDialect) getLoginAttemptByCodeHash(ctx context.Context, tx *sql.Tx, codeHash string) (LoginAttempt, error) {
	r, err := d.q(tx).GetLoginAttemptByCodeHash(ctx, nullableString(codeHash))
	if errors.Is(err, sql.ErrNoRows) {
		return LoginAttempt{}, ErrNotFound
	}
	if err != nil {
		return LoginAttempt{}, err
	}
	return loginAttemptFromPg(r)
}

func (d postgresDialect) consumeLoginAttemptCode(ctx context.Context, tx *sql.Tx, codeHash string, nowMs int64) (LoginAttempt, error) {
	r, err := d.q(tx).ConsumeLoginAttemptCode(ctx, pgdb.ConsumeLoginAttemptCodeParams{
		NowMs: nullInt(&nowMs), CodeHash: nullableString(codeHash),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LoginAttempt{}, ErrNotFound
	}
	if err != nil {
		return LoginAttempt{}, err
	}
	return loginAttemptFromPg(r)
}

func (d postgresDialect) completeLoginAttempt(ctx context.Context, tx *sql.Tx, id, accountID uuid.UUID, amr, codeHash string, codeExpiresAt int64) (LoginAttempt, error) {
	r, err := d.q(tx).CompleteLoginAttempt(ctx, pgdb.CompleteLoginAttemptParams{
		AccountID: nullUUID(accountID), Amr: amr, CodeHash: nullableString(codeHash),
		CodeExpiresAt: nullInt(&codeExpiresAt), ID: id.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LoginAttempt{}, ErrNotFound
	}
	if err != nil {
		return LoginAttempt{}, err
	}
	return loginAttemptFromPg(r)
}

func (d postgresDialect) deleteExpiredLoginAttempts(ctx context.Context, nowMs int64) error {
	return d.q(nil).DeleteExpiredLoginAttempts(ctx, nowMs)
}

func (d postgresDialect) insertLinkAttempt(ctx context.Context, a LinkAttempt) error {
	return d.q(nil).InsertLinkAttempt(ctx, pgdb.InsertLinkAttemptParams{
		ID: a.ID.String(), Method: a.Method, AccountID: a.AccountID.String(),
		ExpiresAt: a.ExpiresAt, CreatedAt: a.CreatedAt, AuthConsumedAt: nullInt(a.AuthConsumedAt),
		CompletedAt: nullInt(a.CompletedAt), OidcProvider: nullableString(a.OIDCProvider),
		OidcState: nullableString(a.OIDCState), OidcNonce: nullableString(a.OIDCNonce),
		OidcCodeVerifier: nullableString(a.OIDCCodeVerifier), OidcCallbackUri: nullableString(a.OIDCCallbackURI),
		OidcRedirectUri: nullableString(a.OIDCRedirectURI),
		OidcVerifiedAt:  nullInt(a.OIDCVerifiedAt), OidcKind: nullableString(a.OIDCKind),
		OidcIssuer: nullableString(a.OIDCIssuer), OidcSub: nullableString(a.OIDCSub),
		WebauthnCeremonyPayload: nullableString(a.WebAuthnCeremonyPayload),
	})
}

func (d postgresDialect) consumeOIDCLinkAttemptByState(ctx context.Context, state string, nowMs int64) (LinkAttempt, error) {
	r, err := d.q(nil).ConsumeOIDCLinkAttemptByState(ctx, pgdb.ConsumeOIDCLinkAttemptByStateParams{
		NowMs: nullInt(&nowMs), OidcState: nullableString(state),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LinkAttempt{}, ErrNotFound
	}
	if err != nil {
		return LinkAttempt{}, err
	}
	return linkAttemptFromPg(r)
}

func (d postgresDialect) verifyOIDCLinkAttempt(ctx context.Context, id uuid.UUID, kind, issuer, sub string, verifiedAt, expiresAt int64) (LinkAttempt, error) {
	r, err := d.q(nil).VerifyOIDCLinkAttempt(ctx, pgdb.VerifyOIDCLinkAttemptParams{
		VerifiedAt: nullInt(&verifiedAt), Kind: nullableString(kind), Issuer: nullableString(issuer),
		Sub: nullableString(sub), ExpiresAt: expiresAt, ID: id.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LinkAttempt{}, ErrNotFound
	}
	if err != nil {
		return LinkAttempt{}, err
	}
	return linkAttemptFromPg(r)
}

func (d postgresDialect) completeOIDCLinkAttempt(ctx context.Context, tx *sql.Tx, id, accountID uuid.UUID, nowMs int64) (LinkAttempt, error) {
	r, err := d.q(tx).CompleteOIDCLinkAttempt(ctx, pgdb.CompleteOIDCLinkAttemptParams{
		NowMs: nullInt(&nowMs), ID: id.String(), AccountID: accountID.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LinkAttempt{}, ErrNotFound
	}
	if err != nil {
		return LinkAttempt{}, err
	}
	return linkAttemptFromPg(r)
}

func (d postgresDialect) consumePasskeyLinkAttempt(ctx context.Context, id, accountID uuid.UUID, nowMs int64) (LinkAttempt, error) {
	r, err := d.q(nil).ConsumePasskeyLinkAttempt(ctx, pgdb.ConsumePasskeyLinkAttemptParams{
		NowMs: nullInt(&nowMs), ID: id.String(), AccountID: accountID.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LinkAttempt{}, ErrNotFound
	}
	if err != nil {
		return LinkAttempt{}, err
	}
	return linkAttemptFromPg(r)
}

func (d postgresDialect) completePasskeyLinkAttempt(ctx context.Context, tx *sql.Tx, id, accountID uuid.UUID, nowMs int64) (LinkAttempt, error) {
	r, err := d.q(tx).CompletePasskeyLinkAttempt(ctx, pgdb.CompletePasskeyLinkAttemptParams{
		NowMs: nullInt(&nowMs), ID: id.String(), AccountID: accountID.String(),
	})
	if errors.Is(err, sql.ErrNoRows) {
		return LinkAttempt{}, ErrNotFound
	}
	if err != nil {
		return LinkAttempt{}, err
	}
	return linkAttemptFromPg(r)
}

func (d postgresDialect) deleteExpiredLinkAttempts(ctx context.Context, nowMs int64) error {
	return d.q(nil).DeleteExpiredLinkAttempts(ctx, nowMs)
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

func (d postgresDialect) updatePasskeyLogin(ctx context.Context, tx *sql.Tx, credentialID string, signCount uint32, backupEligible, backupState bool, lastUsedMs int64) (int64, error) {
	return d.q(tx).UpdateAuthMethodLogin(ctx, pgdb.UpdateAuthMethodLoginParams{
		SignCount:      sql.NullInt64{Int64: int64(signCount), Valid: true},
		BackupEligible: sql.NullInt64{Int64: boolToInt64(backupEligible), Valid: true},
		BackupState:    sql.NullInt64{Int64: boolToInt64(backupState), Valid: true},
		LastUsedAt:     sql.NullInt64{Int64: lastUsedMs, Valid: true},
		CredentialID:   sql.NullString{String: credentialID, Valid: true},
	})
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
