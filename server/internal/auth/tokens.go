package auth

import (
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/amr"
	"github.com/asbplayer/asbplayer/server/internal/token"
)

// tokenIssuer signs access tokens with the server signing material. Session
// handlers own protocol flow. This type owns the issuer clock and TTL.
type tokenIssuer struct {
	signer *token.Signer
	issuer string
	ttl    time.Duration
	now    func() time.Time
}

func newTokenIssuer(signer *token.Signer, issuer string, ttl time.Duration, now func() time.Time) *tokenIssuer {
	return &tokenIssuer{signer: signer, issuer: issuer, ttl: ttl, now: now}
}

func (t *tokenIssuer) mintAccess(clientID string, accountID, familyID uuid.UUID, methods []amr.Value, scope string) (string, error) {
	return token.MintAccess(t.signer, t.issuer, clientID, accountID, familyID, methods, scope, t.now(), t.ttl)
}
