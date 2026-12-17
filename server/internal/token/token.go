// Package token issues and verifies access tokens and generates opaque refresh
// tokens.
//
// Access tokens are ES384 JWTs (typ at+jwt) signed with the server key.
// Refresh tokens are 256-bit random values. Only their SHA-256 hash is stored.
package token

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/go-jose/go-jose/v5"
)

var ErrInvalid = errors.New("token: invalid")

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func b64dec(s string) ([]byte, error) { return base64.RawURLEncoding.DecodeString(s) }

// NewRefreshToken returns a fresh opaque refresh token (asbr_ prefix).
func NewRefreshToken() (plaintext string, err error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return "asbr_" + b64(b[:]), nil
}

// Signer holds the server ES384 signing key.
type Signer struct {
	priv *ecdsa.PrivateKey
	kid  string
}

func thumbprintPub(pub *ecdsa.PublicKey) string {
	thumb, err := (&jose.JSONWebKey{Key: pub}).Thumbprint(crypto.SHA256)
	if err != nil {
		panic(err)
	}
	return b64(thumb) // v5 returns raw hash bytes; RFC 7638 wants base64url
}

func finishSigner(priv *ecdsa.PrivateKey) (*Signer, error) {
	return &Signer{priv: priv, kid: thumbprintPub(&priv.PublicKey)}, nil
}

// NewSigner builds a Signer from PEM-encoded P-384 EC key material.
// Replicas must all use the same signing key.
func NewSigner(keyPEM []byte) (*Signer, error) {
	priv, err := parseECKey(keyPEM)
	if err != nil {
		return nil, err
	}
	return finishSigner(priv)
}

func parseECKey(pemBytes []byte) (*ecdsa.PrivateKey, error) {
	block, _ := pem.Decode(pemBytes)
	if block == nil {
		return nil, fmt.Errorf("signing key is not PEM")
	}
	if k, err := x509.ParseECPrivateKey(block.Bytes); err == nil {
		if k.Curve != elliptic.P384() {
			return nil, fmt.Errorf("signing key must be P-384")
		}
		return k, nil
	}
	anyKey, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("parse signing key: %w", err)
	}
	priv, ok := anyKey.(*ecdsa.PrivateKey)
	if !ok {
		return nil, fmt.Errorf("signing key is not ECDSA")
	}
	if priv.Curve != elliptic.P384() {
		return nil, fmt.Errorf("signing key must be P-384")
	}
	return priv, nil
}

// loadOrCreateFile returns the contents of path, creating it with gen's
// output (mode 0600) if absent. Creation uses O_EXCL so two processes
// starting against the same directory converge on one file instead of
// overwriting each other with different keys.
func loadOrCreateFile(path string, gen func() ([]byte, error)) ([]byte, error) {
	if raw, err := os.ReadFile(path); err == nil && len(raw) > 0 {
		return raw, nil
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	// Missing or empty (a concurrent creator may have just made the file):
	// the O_EXCL create below arbitrates, then stable-reads the winner.
	data, err := gen()
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		if errors.Is(err, os.ErrExist) {
			// Lost the race: read the winner's file once its contents are
			// stable (it may still be mid-write).
			var prev []byte
			for i := 0; i < 50; i++ {
				raw, rerr := os.ReadFile(path)
				if rerr == nil && len(raw) > 0 {
					if len(raw) == len(prev) {
						same := true
						for j := range raw {
							if raw[j] != prev[j] {
								same = false
								break
							}
						}
						if same {
							return raw, nil
						}
					}
					prev = raw
				}
				time.Sleep(10 * time.Millisecond)
			}
			return os.ReadFile(path)
		}
		return nil, err
	}
	defer f.Close()
	if _, err := f.Write(data); err != nil {
		return nil, err
	}
	return data, nil
}

func LoadOrCreateSigner(dir string) (*Signer, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	keyPEM, err := loadOrCreateFile(filepath.Join(dir, "jwt-signing-key.pem"), func() ([]byte, error) {
		priv, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
		if err != nil {
			return nil, err
		}
		der, err := x509.MarshalECPrivateKey(priv)
		if err != nil {
			return nil, err
		}
		return pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: der}), nil
	})
	if err != nil {
		return nil, err
	}
	priv, err := parseECKey(keyPEM)
	if err != nil {
		return nil, err
	}
	return finishSigner(priv)
}

func (s *Signer) Kid() string { return s.kid }

// SigningMaterial exposes the ES384 signing key for access tokens. Replicas
// must share material.
func (s *Signer) SigningMaterial() (crypto.Signer, string) { return s.priv, s.kid }
