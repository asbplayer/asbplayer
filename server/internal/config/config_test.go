package config_test

import (
	"testing"
	"time"

	"github.com/asbplayer/asbplayer/server/internal/config"
)

func setRequiredEnv(t *testing.T) {
	t.Helper()
	t.Setenv("ENV_FILE", "")
	t.Setenv("DATABASE_URL", "postgres://user:pass@localhost:5432/asb?sslmode=disable")
	t.Setenv("JWT_SIGNING_KEY_PEM", "test-signing-key")
}

func TestLoadTrimsPublicURLAndCapsRetention(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com///")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.PublicURL != "https://api.example.com" {
		t.Fatalf("PublicURL = %q", cfg.PublicURL)
	}
	if cfg.WebAuthnRPID != "example.com" {
		t.Fatalf("WebAuthnRPID = %q", cfg.WebAuthnRPID)
	}
	t.Setenv("PUBLIC_URL", "http://evil.example.com")
	if _, err := config.Load(); err == nil {
		t.Fatal("non-https non-localhost PUBLIC_URL accepted")
	}
}

func TestLoadRequiresDatabaseAndSigningMaterial(t *testing.T) {
	t.Setenv("ENV_FILE", "")
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("DATABASE_URL", "")
	t.Setenv("JWT_SIGNING_KEY_PEM", "")
	if _, err := config.Load(); err == nil {
		t.Fatal("missing database URL accepted")
	}
	t.Setenv("DATABASE_URL", "mysql://user:pass@db:3306/asb")
	if _, err := config.Load(); err == nil {
		t.Fatal("non-Postgres database URL accepted")
	}
	t.Setenv("DATABASE_URL", "postgres://user:pass@db:5432/asb")
	if _, err := config.Load(); err == nil {
		t.Fatal("missing signing material accepted")
	}
	t.Setenv("JWT_SIGNING_KEY_PEM", "pem")
	if _, err := config.Load(); err != nil {
		t.Fatalf("valid database and signing material rejected: %v", err)
	}
}

func TestLoadSessionConfig(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("SESSION_CLIENT_ID", "client-1")
	t.Setenv("SESSION_REDIRECT_URIS", "https://a.example/cb, https://b.example/cb")
	t.Setenv("CLIENT_LOGIN_URL", "https://app.example/auth")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.SessionClientID != "client-1" || len(cfg.SessionRedirectURIs) != 2 {
		t.Fatalf("session config: id=%q redirects=%v", cfg.SessionClientID, cfg.SessionRedirectURIs)
	}
	t.Setenv("CLIENT_LOGIN_URL", "")
	if _, err := config.Load(); err == nil {
		t.Fatal("missing CLIENT_LOGIN_URL accepted with SESSION_REDIRECT_URIS")
	}
}

func TestLoadValidatesWebAuthnRPIDOriginCoherenceAndTTL(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("WEBAUTHN_ORIGINS", "https://app.example.com,http://localhost:3000")
	if _, err := config.Load(); err == nil {
		t.Fatal("origin outside WEBAUTHN_RP_ID registrable domain accepted")
	}
	t.Setenv("WEBAUTHN_ORIGINS", "https://app.example.com")
	t.Setenv("ACCESS_TOKEN_TTL", "16m")
	if _, err := config.Load(); err == nil {
		t.Fatal("ACCESS_TOKEN_TTL over 15m accepted")
	}
	t.Setenv("ACCESS_TOKEN_TTL", "0s")
	if _, err := config.Load(); err == nil {
		t.Fatal("zero ACCESS_TOKEN_TTL accepted")
	}
	t.Setenv("ACCESS_TOKEN_TTL", "5m")
	t.Setenv("REFRESH_GRACE_WINDOW", "-1s")
	if _, err := config.Load(); err == nil {
		t.Fatal("negative REFRESH_GRACE_WINDOW accepted")
	}
	t.Setenv("REFRESH_GRACE_WINDOW", "30s")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.WebAuthnRPID != "example.com" || cfg.AccessTTL.String() != "5m0s" {
		t.Fatalf("cfg WebAuthnRPID=%q ttl=%s", cfg.WebAuthnRPID, cfg.AccessTTL)
	}
}

func TestLoadDefaultWebAuthnRPIDUsesRegistrableDomain(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.shop.example.co.uk")
	t.Setenv("WEBAUTHN_ORIGINS", "https://app.shop.example.co.uk")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.WebAuthnRPID != "example.co.uk" {
		t.Fatalf("WebAuthnRPID = %q", cfg.WebAuthnRPID)
	}
}

func TestLoadCORSOrigins(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORSOrigins) != 1 || cfg.CORSOrigins[0] != "chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab" {
		t.Fatalf("default CORSOrigins = %v", cfg.CORSOrigins)
	}
	if len(cfg.WebAuthnOrigins) != 1 || cfg.WebAuthnOrigins[0] != "https://api.example.com" {
		t.Fatalf("CORS default leaked into WebAuthnOrigins: %v", cfg.WebAuthnOrigins)
	}
	t.Setenv("CORS_ORIGINS", " chrome-extension://dev-id/ , moz-extension://123e4567-e89b-12d3-a456-426614174000")
	t.Setenv("WEBAUTHN_ORIGINS", "https://passkey.example.com")
	cfg, err = config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.CORSOrigins) != 2 || cfg.CORSOrigins[0] != "chrome-extension://dev-id" ||
		cfg.CORSOrigins[1] != "moz-extension://123e4567-e89b-12d3-a456-426614174000" {
		t.Fatalf("CORSOrigins = %v", cfg.CORSOrigins)
	}
	if len(cfg.WebAuthnOrigins) != 1 || cfg.WebAuthnOrigins[0] != "https://passkey.example.com" {
		t.Fatalf("WebAuthnOrigins changed by CORS_ORIGINS: %v", cfg.WebAuthnOrigins)
	}
	for _, invalid := range []string{"not a url", "https://app.example.com/path", "javascript:alert(1)"} {
		t.Setenv("CORS_ORIGINS", invalid)
		if _, err := config.Load(); err == nil {
			t.Fatalf("invalid CORS_ORIGINS %q accepted", invalid)
		}
	}
}

func TestLoadRefreshTokenRetention(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.RefreshRetention != 24*time.Hour {
		t.Fatalf("default RefreshRetention = %s", cfg.RefreshRetention)
	}
	t.Setenv("REFRESH_TOKEN_RETENTION", "30s")
	if _, err := config.Load(); err == nil {
		t.Fatal("retention below grace window accepted")
	}
	t.Setenv("REFRESH_TOKEN_RETENTION", "0s")
	if _, err := config.Load(); err == nil {
		t.Fatal("zero retention accepted")
	}
	t.Setenv("REFRESH_TOKEN_RETENTION", "1m")
	cfg, err = config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.RefreshRetention != time.Minute {
		t.Fatalf("RefreshRetention = %s", cfg.RefreshRetention)
	}
}

func TestLoadProductionConfigMatrix(t *testing.T) {
	setRequiredEnv(t)
	const chromeRedirect = "https://hkledmpjpaehamkiehglnbelcpdflcab.chromiumapp.org/"
	const firefoxRedirect = "https://f218d22ed76d6a04bb64bf00a3441ee8908c5e7d.extensions.allizom.org/"
	t.Setenv("PUBLIC_URL", "https://api.asbplayer.dev")
	t.Setenv("LISTEN_ADDR", ":8443")
	t.Setenv("WEBAUTHN_RP_ID", "asbplayer.dev")
	t.Setenv("WEBAUTHN_ORIGINS", "https://app.asbplayer.dev")
	t.Setenv("CORS_ORIGINS", "https://app.asbplayer.dev,chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab")
	t.Setenv("SESSION_CLIENT_ID", "asbplayer-extension")
	t.Setenv("SESSION_REDIRECT_URIS", chromeRedirect+", "+firefoxRedirect)
	t.Setenv("CLIENT_LOGIN_URL", "https://app.asbplayer.dev/auth")
	t.Setenv("ACCESS_TOKEN_TTL", "15m")
	t.Setenv("REFRESH_IDLE_EXPIRY", "4320h")
	t.Setenv("REFRESH_GRACE_WINDOW", "60s")
	t.Setenv("REFRESH_TOKEN_RETENTION", "24h")

	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.PublicURL != "https://api.asbplayer.dev" || cfg.WebAuthnRPID != "asbplayer.dev" ||
		len(cfg.SessionRedirectURIs) != 2 || cfg.SessionRedirectURIs[0] != chromeRedirect ||
		cfg.SessionRedirectURIs[1] != firefoxRedirect || cfg.ClientLoginURL != "https://app.asbplayer.dev/auth" {
		t.Fatalf("production config = %+v", cfg)
	}
	if len(cfg.WebAuthnOrigins) != 1 || cfg.WebAuthnOrigins[0] != "https://app.asbplayer.dev" ||
		len(cfg.CORSOrigins) != 2 || cfg.CORSOrigins[1] != "chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab" {
		t.Fatalf("origins = webauthn=%v cors=%v", cfg.WebAuthnOrigins, cfg.CORSOrigins)
	}
}

func TestLoadRejectsMalformedOriginsAndRedirects(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	for _, tc := range []struct {
		name string
		env  string
		val  string
	}{
		{name: "webauthn origin path", env: "WEBAUTHN_ORIGINS", val: "https://app.example.com/auth"},
		{name: "webauthn origin http remote", env: "WEBAUTHN_ORIGINS", val: "http://app.example.com"},
		{name: "client login non-http", env: "CLIENT_LOGIN_URL", val: "javascript:alert(1)"},
		{name: "redirect javascript", env: "SESSION_REDIRECT_URIS", val: "javascript:alert(1)"},
		{name: "redirect fragment", env: "SESSION_REDIRECT_URIS", val: "https://client.example/callback#fragment"},
		{name: "redirect empty host", env: "SESSION_REDIRECT_URIS", val: "https:///callback"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv(tc.env, tc.val)
			if _, err := config.Load(); err == nil {
				t.Fatal("invalid config accepted")
			}
		})
	}
}
