package config_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/config"
)

func writeOIDCFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "oidc-providers.json")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestLoadOIDCProvidersFromEnvSecret(t *testing.T) {
	setRequiredEnv(t)
	path := writeOIDCFile(t, `{"providers":[{"id":"google","issuer":"https://accounts.google.com","client_id":"client-1"}]}`)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("OIDC_PROVIDERS_FILE", path)
	t.Setenv("OIDC_GOOGLE_CLIENT_SECRET", "secret-1")

	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.OIDCProviders) != 1 {
		t.Fatalf("providers = %+v", cfg.OIDCProviders)
	}
	provider := cfg.OIDCProviders[0]
	if provider.ID != "google" || provider.Name != "google" || provider.ClientSecret != "secret-1" ||
		len(provider.Scopes) != 2 || provider.Scopes[0] != "openid" || provider.Scopes[1] != "profile" {
		t.Fatalf("provider = %+v", provider)
	}
}

func TestLoadOIDCProvidersFromSecretFile(t *testing.T) {
	setRequiredEnv(t)
	path := writeOIDCFile(t, `{"providers":[{"id":"company","name":"Company SSO","issuer":"https://id.example.com/realm","client_id":"client-2","scopes":["openid"]}]}`)
	secretPath := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secretPath, []byte("file-secret\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("OIDC_PROVIDERS_FILE", path)
	t.Setenv("OIDC_COMPANY_CLIENT_SECRET", "")
	t.Setenv("OIDC_COMPANY_CLIENT_SECRET_FILE", secretPath)

	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.OIDCProviders[0].ClientSecret != "file-secret" {
		t.Fatalf("secret = %q", cfg.OIDCProviders[0].ClientSecret)
	}
}

func TestLoadOAuth2Providers(t *testing.T) {
	setRequiredEnv(t)
	path := writeOIDCFile(t, `{"providers":[{"id":"github","name":"GitHub","kind":"oauth2","issuer":"https://github.com","client_id":"gh-client","scopes":["read:user"],"authorization_endpoint":"https://github.com/login/oauth/authorize","token_endpoint":"https://github.com/login/oauth/access_token","userinfo_endpoint":"https://api.github.com/user"}]}`)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("OIDC_PROVIDERS_FILE", path)
	t.Setenv("OIDC_GITHUB_CLIENT_SECRET", "gh-secret")

	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	provider := cfg.OIDCProviders[0]
	if provider.Kind != "oauth2" || provider.SubjectField != "id" ||
		provider.ClientSecret != "gh-secret" || provider.UserinfoEndpoint != "https://api.github.com/user" {
		t.Fatalf("provider = %+v", provider)
	}
}

func TestLoadOIDCProvidersValidation(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	cases := []struct {
		name    string
		content string
	}{
		{name: "missing secret", content: `{"providers":[{"id":"google","issuer":"https://accounts.google.com","client_id":"c"}]}`},
		{name: "inline secret rejected", content: `{"providers":[{"id":"google","issuer":"https://accounts.google.com","client_id":"c","client_secret":"x"}]}`},
		{name: "env collision", content: `{"providers":[{"id":"foo-bar","issuer":"https://a.example","client_id":"c"},{"id":"foo_bar","issuer":"https://b.example","client_id":"c"}]}`},
		{name: "http issuer", content: `{"providers":[{"id":"google","issuer":"http://idp.example","client_id":"c"}]}`},
		{name: "missing openid scope", content: `{"providers":[{"id":"google","issuer":"https://idp.example","client_id":"c","scopes":["profile"]}]}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			path := writeOIDCFile(t, tc.content)
			t.Setenv("OIDC_PROVIDERS_FILE", path)
			t.Setenv("OIDC_GOOGLE_CLIENT_SECRET", "secret")
			t.Setenv("OIDC_FOO_BAR_CLIENT_SECRET", "secret")
			if tc.name == "missing secret" {
				t.Setenv("OIDC_GOOGLE_CLIENT_SECRET", "")
			}
			if _, err := config.Load(); err == nil {
				t.Fatal("invalid OIDC config accepted")
			}
		})
	}
}

func TestLoadOIDCProvidersDisabledWhenUnset(t *testing.T) {
	setRequiredEnv(t)
	t.Setenv("PUBLIC_URL", "https://api.example.com")
	t.Setenv("OIDC_PROVIDERS_FILE", "")
	cfg, err := config.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(cfg.OIDCProviders) != 0 {
		t.Fatalf("providers = %+v", cfg.OIDCProviders)
	}
}
