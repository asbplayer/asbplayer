package config

import (
	"log/slog"
	"net/url"
)

// LogValue implements slog.LogValuer so startup configuration logging cannot
// accidentally include credentials or signing material.
func (c Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("public_url", c.PublicURL),
		slog.String("listen_addr", c.ListenAddr),
		slog.String("database_url", c.DatabaseURL.String()),
		slog.String("database_path", c.DatabasePath),
		slog.String("secrets_dir", c.SecretsDir),
		slog.String("signing_key_pem", c.SigningKeyPEM.String()),
		slog.String("session_client_id", c.SessionClientID),
		slog.Any("session_redirect_uris", c.SessionRedirectURIs),
		slog.String("client_login_url", c.ClientLoginURL),
		slog.Bool("allow_key_change", c.AllowKeyChange),
		slog.String("webauthn_rp_id", c.WebAuthnRPID),
		slog.Any("webauthn_origins", c.WebAuthnOrigins),
		slog.Any("cors_origins", c.CORSOrigins),
		slog.String("access_ttl", c.AccessTTL.String()),
		slog.String("refresh_idle", c.RefreshIdle.String()),
		slog.String("grace_window", c.GraceWindow.String()),
		slog.String("refresh_token_retention", c.RefreshRetention.String()),
		slog.Any("oidc_providers", redactedOIDCProviders(c.OIDCProviders)),
	)
}

func redactURL(raw string) string {
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return redactedValue
	}
	u.User = nil
	if u.RawQuery != "" {
		query := u.Query()
		for key := range query {
			query[key] = []string{redactedValue}
		}
		u.RawQuery = query.Encode()
	}
	if u.Fragment != "" {
		u.Fragment = redactedValue
	}
	return u.String()
}

func redactedOIDCProviders(providers []OIDCProvider) []map[string]any {
	out := make([]map[string]any, 0, len(providers))
	for _, provider := range providers {
		out = append(out, map[string]any{
			"id":                     provider.ID,
			"name":                   provider.Name,
			"kind":                   provider.Kind,
			"issuer":                 provider.Issuer,
			"client_id":              provider.ClientID,
			"client_secret":          provider.ClientSecret.String(),
			"scopes":                 provider.Scopes,
			"authorization_endpoint": provider.AuthorizationEndpoint,
			"token_endpoint":         provider.TokenEndpoint,
			"userinfo_endpoint":      provider.UserinfoEndpoint,
			"subject_field":          provider.SubjectField,
		})
	}
	return out
}
