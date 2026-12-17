// Package config loads server configuration from the environment.
//
// PUBLIC_URL is the single source of truth for the external base URL. Session
// redirect URIs and issuer values are built from it, never from Host or
// X-Forwarded-* headers, because self-hosters sit behind reverse proxies.
package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/net/publicsuffix"
)

type Config struct {
	PublicURL  string // e.g. https://api.asbplayer.dev (no trailing slash)
	ListenAddr string
	// DatabaseURL, when set (postgres://…), selects Postgres. Otherwise
	// SQLite at DatabasePath is used (single-instance self-host/dev).
	DatabaseURL  DatabaseURL
	DatabasePath string
	SecretsDir   string // signing key; defaults to DB dir
	// SigningKeyPEM, when set, supplies the ES384 signing key directly
	// (required for replicas, which must share the same key).
	SigningKeyPEM Secret
	// SessionClientID/SessionRedirectURIs configure the single static client
	// of the session protocol. Empty redirects disable the session endpoints.
	SessionClientID     string
	SessionRedirectURIs []string
	// ClientLoginURL is where /auth/authorize redirects to collect credentials
	// (the web client's /auth route, e.g. https://app.asbplayer.dev/auth).
	// Required whenever SessionRedirectURIs is set.
	ClientLoginURL string
	AllowKeyChange bool

	// WebAuthnRPID is the passkey relying-party ID. It defaults to the PublicURL
	// registrable domain, which assumes the web app shares that domain.
	WebAuthnRPID string
	// WebAuthnOrigins are the passkey RP origins and are also allowed for
	// app-page API CORS. Defaults to PublicURL.
	WebAuthnOrigins []string
	// CORSOrigins is the API CORS allowlist for origins that are not WebAuthn
	// RP origins, such as browser extensions. These entries are intentionally
	// separate from WebAuthnOrigins and are not checked against WebAuthnRPID.
	// Defaults to the published Chrome extension origin.
	CORSOrigins []string

	AccessTTL        time.Duration
	RefreshIdle      time.Duration
	GraceWindow      time.Duration
	RefreshRetention time.Duration

	// OIDCProviders are optional external identity providers. Empty disables
	// federated login.
	OIDCProviders []OIDCProvider
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func parseDuration(key string, def time.Duration) (time.Duration, error) {
	v := env(key, "")
	if v == "" {
		return def, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", key, err)
	}
	return d, nil
}

func Load() (Config, error) {
	if err := loadDotEnvFile(".env.local"); err != nil {
		return Config{}, fmt.Errorf("load .env.local: %w", err)
	}
	cfg := Config{
		PublicURL:           strings.TrimRight(env("PUBLIC_URL", "http://localhost:8080"), "/"),
		ListenAddr:          env("LISTEN_ADDR", ":8080"),
		DatabaseURL:         DatabaseURL(env("DATABASE_URL", "")),
		DatabasePath:        env("DATABASE_PATH", "authserver.db"),
		SigningKeyPEM:       Secret(os.Getenv("JWT_SIGNING_KEY_PEM")),
		SessionClientID:     env("SESSION_CLIENT_ID", "asbplayer-extension"),
		SessionRedirectURIs: splitList(env("SESSION_REDIRECT_URIS", "")),
		ClientLoginURL:      env("CLIENT_LOGIN_URL", ""),
		AllowKeyChange:      env("ALLOW_KEY_CHANGE", "") == "true",
	}
	if len(cfg.SessionRedirectURIs) > 0 && cfg.ClientLoginURL == "" {
		return cfg, fmt.Errorf("CLIENT_LOGIN_URL must be set when SESSION_REDIRECT_URIS is set")
	}
	if cfg.DatabaseURL != "" && !strings.HasPrefix(cfg.DatabaseURL.Reveal(), "postgres://") && !strings.HasPrefix(cfg.DatabaseURL.Reveal(), "postgresql://") {
		return cfg, fmt.Errorf("DATABASE_URL must be a postgres:// URL")
	}
	// Replicas must share signing material. Silently generating per-replica
	// files would make access tokens inconsistent across instances.
	if cfg.DatabaseURL != "" && cfg.SigningKeyPEM == "" {
		return cfg, fmt.Errorf("JWT_SIGNING_KEY_PEM is required when DATABASE_URL is set")
	}
	u, err := url.Parse(cfg.PublicURL)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return cfg, fmt.Errorf("PUBLIC_URL %q is not a valid absolute URL", cfg.PublicURL)
	}
	if u.Scheme != "https" && u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" {
		return cfg, fmt.Errorf("PUBLIC_URL must be https (got %s)", u.Scheme)
	}
	if u.Path != "" && u.Path != "/" {
		return cfg, fmt.Errorf("PUBLIC_URL must not contain a path")
	}
	if cfg.ClientLoginURL != "" && !validLoginURL(cfg.ClientLoginURL) {
		return cfg, fmt.Errorf("CLIENT_LOGIN_URL %q is not a valid absolute http(s) URL", cfg.ClientLoginURL)
	}
	for _, redirect := range cfg.SessionRedirectURIs {
		if !validSessionRedirectURI(redirect) {
			return cfg, fmt.Errorf("SESSION_REDIRECT_URIS contains invalid URI %q", redirect)
		}
	}
	cfg.WebAuthnRPID = env("WEBAUTHN_RP_ID", defaultWebAuthnRPID(u.Hostname()))
	cfg.WebAuthnOrigins = splitList(env("WEBAUTHN_ORIGINS", cfg.PublicURL))
	cfg.CORSOrigins = splitList(env("CORS_ORIGINS", defaultChromeExtensionOrigin))
	for i, origin := range cfg.CORSOrigins {
		origin = strings.TrimRight(strings.TrimSpace(origin), "/")
		parsed, err := url.Parse(origin)
		if err != nil || parsed.Host == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" ||
			(parsed.Scheme != "https" && parsed.Scheme != "http" && parsed.Scheme != "chrome-extension" && parsed.Scheme != "moz-extension") {
			return cfg, fmt.Errorf("CORS_ORIGINS contains invalid origin %q", origin)
		}
		cfg.CORSOrigins[i] = origin
	}
	if cfg.WebAuthnRPID == "" || strings.ContainsAny(cfg.WebAuthnRPID, "/: \t") {
		return cfg, fmt.Errorf("WEBAUTHN_RP_ID %q is invalid", cfg.WebAuthnRPID)
	}
	for _, origin := range cfg.WebAuthnOrigins {
		originURL, err := url.Parse(origin)
		if err != nil || !validOriginURL(originURL) {
			return cfg, fmt.Errorf("WEBAUTHN_ORIGINS contains invalid origin %q", origin)
		}
		host := originURL.Hostname()
		if host != cfg.WebAuthnRPID && !strings.HasSuffix(host, "."+cfg.WebAuthnRPID) {
			return cfg, fmt.Errorf("WEBAUTHN_ORIGINS host %q is not under WEBAUTHN_RP_ID %q", host, cfg.WebAuthnRPID)
		}
	}
	cfg.SecretsDir = env("SECRETS_DIR", filepath.Dir(cfg.DatabasePath))
	if cfg.AccessTTL, err = parseDuration("ACCESS_TOKEN_TTL", 15*time.Minute); err != nil {
		return cfg, err
	}
	if cfg.AccessTTL <= 0 || cfg.AccessTTL > 15*time.Minute {
		return cfg, fmt.Errorf("ACCESS_TOKEN_TTL must be greater than 0 and at most 15m")
	}
	if cfg.RefreshIdle, err = parseDuration("REFRESH_IDLE_EXPIRY", 180*24*time.Hour); err != nil {
		return cfg, err
	}
	if cfg.RefreshIdle <= 0 {
		return cfg, fmt.Errorf("REFRESH_IDLE_EXPIRY must be greater than 0")
	}
	if cfg.GraceWindow, err = parseDuration("REFRESH_GRACE_WINDOW", 60*time.Second); err != nil {
		return cfg, err
	}
	if cfg.GraceWindow < 0 {
		return cfg, fmt.Errorf("REFRESH_GRACE_WINDOW must not be negative")
	}
	if cfg.RefreshRetention, err = parseDuration("REFRESH_TOKEN_RETENTION", 24*time.Hour); err != nil {
		return cfg, err
	}
	if cfg.RefreshRetention <= 0 {
		return cfg, fmt.Errorf("REFRESH_TOKEN_RETENTION must be positive")
	}
	if cfg.RefreshRetention < cfg.GraceWindow {
		return cfg, fmt.Errorf("REFRESH_TOKEN_RETENTION must be at least REFRESH_GRACE_WINDOW")
	}
	if cfg.OIDCProviders, err = loadOIDCProviders(env("OIDC_PROVIDERS_FILE", "")); err != nil {
		return cfg, fmt.Errorf("OIDC_PROVIDERS_FILE: %w", err)
	}

	return cfg, nil
}

func validLoginURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" {
		return false
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	if u.Scheme == "http" && u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" {
		return false
	}
	return true
}

func validSessionRedirectURI(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil || u.Fragment != "" {
		return false
	}
	switch u.Scheme {
	case "https", "moz-extension":
		return true
	case "http":
		return u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	default:
		return false
	}
}

func validOriginURL(u *url.URL) bool {
	if u == nil || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return false
	}
	return u.Scheme == "https" || u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
}

func defaultWebAuthnRPID(host string) string {
	if host == "" || host == "localhost" || net.ParseIP(host) != nil {
		return host
	}
	domain, err := publicsuffix.EffectiveTLDPlusOne(host)
	if err != nil {
		return host
	}
	return domain
}

const defaultChromeExtensionOrigin = "chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab"

func splitList(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
