package token_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v5"
	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"

	"github.com/asbplayer/asbplayer/server/internal/token"
)

func signAccessClaims(t *testing.T, key any, alg jose.SignatureAlgorithm, kid string, claims map[string]any) string {
	t.Helper()
	typ := ""
	if alg == jose.ES384 {
		typ = "at+jwt"
	}
	return signAccessClaimsWithType(t, key, alg, kid, typ, claims)
}

func signAccessClaimsWithType(t *testing.T, key any, alg jose.SignatureAlgorithm, kid, typ string, claims map[string]any) string {
	t.Helper()
	opts := &jose.SignerOptions{}
	if typ != "" {
		opts.WithType(jose.ContentType(typ))
	}
	if kid != "" {
		opts.WithHeader(jose.HeaderKey("kid"), kid)
	}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: alg, Key: key}, opts)
	if err != nil {
		t.Fatal(err)
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	obj, err := signer.Sign(payload)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := obj.CompactSerialize()
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

var testFamilyID = uuid.MustParse("0197c5c0-0000-7000-8000-000000000002")

func baseClaims(issuer, accountID string, now time.Time) map[string]any {
	return map[string]any{
		"iss":       issuer,
		"sub":       token.SubjectPrefix + accountID,
		"aud":       token.AccessAudience,
		"client_id": "test-client",
		"fid":       testFamilyID,
		"amr":       []amr.Value{amr.WebAuthn},
		"scope":     "sync media",
		"iat":       now.Unix(),
		"exp":       now.Add(15 * time.Minute).Unix(),
		"jti":       "test-jti",
	}
}

func TestVerifierValidToken(t *testing.T) {
	signer, err := token.LoadOrCreateSigner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	const issuer = "https://api.example"
	accountID := uuid.MustParse("0197c5c0-0000-7000-8000-000000000001")
	now := time.Unix(1_700_000_000, 0)
	raw, err := token.MintAccess(
		signer,
		issuer,
		"test-client",
		accountID,
		testFamilyID,
		[]amr.Value{amr.WebAuthn},
		"sync media",
		now,
		15*time.Minute,
	)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := token.NewVerifier(signer, issuer, func() time.Time { return now }).Verify(raw)
	if err != nil {
		t.Fatal(err)
	}
	if claims.AccountID != accountID || claims.FamilyID != testFamilyID || claims.ClientID != "test-client" {
		t.Fatalf("client = %q account = %q family = %q", claims.ClientID, claims.AccountID, claims.FamilyID)
	}
	if !claims.HasScope(token.ScopeSync) || !claims.HasScope(token.ScopeMedia) || claims.HasScope("admin") {
		t.Fatalf("scopes = %v", claims.Scopes)
	}
	if !claims.IssuedAt.Equal(now) || !claims.ExpiresAt.Equal(now.Add(15*time.Minute)) {
		t.Fatalf("times = %v / %v", claims.IssuedAt, claims.ExpiresAt)
	}
}

func TestVerifierRejectsInvalidTokens(t *testing.T) {
	signer, err := token.LoadOrCreateSigner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	otherSigner, err := token.LoadOrCreateSigner(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	const issuer = "https://api.example"
	accountID := uuid.MustParse("0197c5c0-0000-7000-8000-000000000001")
	now := time.Unix(1_700_000_000, 0)
	valid, err := token.MintAccess(signer, issuer, "test-client", accountID, testFamilyID, nil, "sync", now, 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	key, kid := signer.SigningMaterial()
	otherKey, _ := otherSigner.SigningMaterial()
	tampered := valid[:len(valid)-1] + "A"
	if valid[len(valid)-1] == 'A' {
		tampered = valid[:len(valid)-1] + "B"
	}

	tests := []struct {
		name  string
		raw   string
		now   time.Time
		valid bool
	}{
		{name: "tampered signature", raw: tampered, now: now},
		{name: "wrong key with matching kid", raw: signAccessClaims(t, otherKey, jose.ES384, kid, baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "wrong kid", raw: signAccessClaims(t, key, jose.ES384, "other-kid", baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "missing kid", raw: signAccessClaims(t, key, jose.ES384, "", baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "wrong typ", raw: signAccessClaimsWithType(t, key, jose.ES384, kid, "JWT", baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "missing typ", raw: signAccessClaimsWithType(t, key, jose.ES384, kid, "", baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "missing jti", raw: signAccessClaims(t, key, jose.ES384, kid, func() map[string]any {
			claims := baseClaims(issuer, accountID.String(), now)
			delete(claims, "jti")
			return claims
		}()), now: now},
		{name: "wrong algorithm", raw: signAccessClaims(t, []byte("01234567890123456789012345678901"), jose.HS256, kid, baseClaims(issuer, accountID.String(), now)), now: now},
		{name: "wrong issuer", raw: signAccessClaims(t, key, jose.ES384, kid, baseClaims("https://other.example", accountID.String(), now)), now: now},
		{name: "wrong audience", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": "other-api",
			"scope": "sync", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "invalid subject", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": "acct:not-a-uuid", "aud": token.AccessAudience,
			"scope": "sync", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "missing client id", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"fid": testFamilyID, "scope": "sync", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "missing family claim", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"scope": "sync", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "invalid family claim", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"fid": "not-a-uuid", "scope": "sync", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "missing exp", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"fid": testFamilyID, "scope": "sync", "iat": now.Unix(),
		}), now: now},
		{name: "expired", raw: valid, now: now.Add(15*time.Minute + 31*time.Second)},
		{name: "future iat", raw: valid, now: now.Add(-31 * time.Second)},
		{name: "wildcard scope", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"scope": "sync *", "iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
		{name: "missing scope", raw: signAccessClaims(t, key, jose.ES384, kid, map[string]any{
			"iss": issuer, "sub": token.SubjectPrefix + accountID.String(), "aud": token.AccessAudience,
			"iat": now.Unix(), "exp": now.Add(time.Minute).Unix(),
		}), now: now},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			verifier := token.NewVerifier(signer, issuer, func() time.Time { return tc.now })
			if _, err := verifier.Verify(tc.raw); err == nil {
				t.Fatal("invalid token accepted")
			}
		})
	}
}
