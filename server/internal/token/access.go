package token

import (
	"crypto/ecdsa"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/go-jose/go-jose/v5"
	"github.com/go-jose/go-jose/v5/jwt"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
)

const (
	AccessAudience = "asbplayer-api"
	SubjectPrefix  = "acct:"
	FamilyIDClaim  = "fid"

	ScopeSync    = "sync"
	ScopeMedia   = "media"
	ScopeAccount = "account"

	accessClockSkew = 30 * time.Second
)

// AccessClaims is the verified content of an access token.
type AccessClaims struct {
	ClientID  string
	AccountID uuid.UUID
	FamilyID  uuid.UUID
	AMR       []amr.Value
	Scopes    []string
	IssuedAt  time.Time
	ExpiresAt time.Time
}

func (c AccessClaims) HasScope(scope string) bool {
	for _, s := range c.Scopes {
		if s == scope {
			return true
		}
	}
	return false
}

type rawAccessClaims struct {
	Issuer    string      `json:"iss"`
	Subject   string      `json:"sub"`
	Audience  string      `json:"aud"`
	ClientID  string      `json:"client_id"`
	FamilyID  string      `json:"fid"`
	AMR       []amr.Value `json:"amr"`
	Scope     string      `json:"scope"`
	IssuedAt  *int64      `json:"iat"`
	ExpiresAt *int64      `json:"exp"`
	JTI       string      `json:"jti"`
}

func parseScopes(raw string) ([]string, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, ErrInvalid
	}
	scopes := make([]string, 0)
	seen := make(map[string]bool)
	for _, scope := range strings.Fields(raw) {
		if scope == "*" || scope == "all" {
			return nil, ErrInvalid
		}
		if seen[scope] {
			continue
		}
		seen[scope] = true
		scopes = append(scopes, scope)
	}
	if len(scopes) == 0 {
		return nil, ErrInvalid
	}
	return scopes, nil
}

// MintAccess creates an ES384 access JWT with the shared claim shape.
func MintAccess(signer *Signer, issuer, clientID string, accountID, familyID uuid.UUID, methods []amr.Value, scope string, now time.Time, ttl time.Duration) (string, error) {
	if signer == nil {
		return "", ErrInvalid
	}
	if clientID == "" {
		return "", fmt.Errorf("%w: invalid client id", ErrInvalid)
	}
	if accountID == uuid.Nil {
		return "", fmt.Errorf("%w: invalid account id", ErrInvalid)
	}
	if familyID == uuid.Nil {
		return "", fmt.Errorf("%w: invalid family id", ErrInvalid)
	}
	if _, err := parseScopes(scope); err != nil {
		return "", err
	}
	key, kid := signer.SigningMaterial()
	signerObj, err := jose.NewSigner(
		jose.SigningKey{Algorithm: jose.ES384, Key: key},
		(&jose.SignerOptions{}).WithType("at+jwt").WithHeader(jose.HeaderKey("kid"), kid),
	)
	if err != nil {
		return "", err
	}
	jti := make([]byte, 16)
	if _, err := rand.Read(jti); err != nil {
		return "", err
	}
	claims := map[string]any{
		"iss": issuer, "sub": SubjectPrefix + accountID.String(), "aud": AccessAudience,
		"client_id": clientID, FamilyIDClaim: familyID.String(), "amr": methods, "scope": scope,
		"iat": now.Unix(), "exp": now.Add(ttl).Unix(), "jti": b64(jti),
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	obj, err := signerObj.Sign(payload)
	if err != nil {
		return "", err
	}
	return obj.CompactSerialize()
}

// Verifier checks access JWTs issued with the server signing key.
type Verifier struct {
	key    *ecdsa.PublicKey
	kid    string
	issuer string
	now    func() time.Time
}

func NewVerifier(signer *Signer, issuer string, now func() time.Time) *Verifier {
	if now == nil {
		now = time.Now
	}
	v := &Verifier{issuer: issuer, now: now}
	if signer != nil {
		v.key = &signer.priv.PublicKey
		v.kid = signer.kid
	}
	return v
}

func (v *Verifier) Verify(raw string) (AccessClaims, error) {
	if v == nil || v.key == nil || v.kid == "" || v.issuer == "" || raw == "" {
		return AccessClaims{}, ErrInvalid
	}
	parsed, err := jwt.ParseSigned(raw, []jose.SignatureAlgorithm{jose.ES384})
	if err != nil || len(parsed.Headers) != 1 {
		return AccessClaims{}, ErrInvalid
	}
	header := parsed.Headers[0]
	if header.Algorithm != string(jose.ES384) || header.KeyID != v.kid || header.JSONWebKey != nil {
		return AccessClaims{}, ErrInvalid
	}
	typRaw, ok := header.Other[jose.HeaderType]
	if !ok {
		return AccessClaims{}, ErrInvalid
	}
	var typ string
	if err := json.Unmarshal([]byte(typRaw), &typ); err != nil || typ != "at+jwt" {
		return AccessClaims{}, ErrInvalid
	}
	var claims rawAccessClaims
	if err := parsed.Claims(v.key, &claims); err != nil {
		return AccessClaims{}, ErrInvalid
	}
	if claims.JTI == "" || claims.ClientID == "" {
		return AccessClaims{}, ErrInvalid
	}
	if claims.Issuer != v.issuer || claims.Audience != AccessAudience {
		return AccessClaims{}, ErrInvalid
	}
	if !strings.HasPrefix(claims.Subject, SubjectPrefix) {
		return AccessClaims{}, ErrInvalid
	}
	accountID := strings.TrimPrefix(claims.Subject, SubjectPrefix)
	accountUUID, err := uuid.Parse(accountID)
	if err != nil || accountUUID.String() != accountID {
		return AccessClaims{}, ErrInvalid
	}
	familyUUID, err := uuid.Parse(claims.FamilyID)
	if err != nil || familyUUID.String() != claims.FamilyID {
		return AccessClaims{}, ErrInvalid
	}
	if claims.IssuedAt == nil || claims.ExpiresAt == nil {
		return AccessClaims{}, ErrInvalid
	}
	iat := time.Unix(*claims.IssuedAt, 0)
	exp := time.Unix(*claims.ExpiresAt, 0)
	if !exp.After(iat) {
		return AccessClaims{}, ErrInvalid
	}
	now := v.now()
	if now.Before(iat.Add(-accessClockSkew)) || !now.Before(exp.Add(accessClockSkew)) {
		return AccessClaims{}, ErrInvalid
	}
	scopes, err := parseScopes(claims.Scope)
	if err != nil {
		return AccessClaims{}, ErrInvalid
	}
	return AccessClaims{
		ClientID:  claims.ClientID,
		AccountID: accountUUID,
		FamilyID:  familyUUID,
		AMR:       append([]amr.Value(nil), claims.AMR...),
		Scopes:    scopes,
		IssuedAt:  iat,
		ExpiresAt: exp,
	}, nil
}
