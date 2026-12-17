package config_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/config"
)

func TestConfigLogValueRedactsSecrets(t *testing.T) {
	old := slog.Default()
	buf := &bytes.Buffer{}
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })

	cfg := config.Config{
		PublicURL:       "https://api.example.com",
		ListenAddr:      ":8080",
		DatabaseURL:     "postgres://dbuser:db-secret@db.example:5432/asb?sslmode=require&token=query-secret",
		DatabasePath:    "/var/lib/asb/auth.db",
		SecretsDir:      "/var/lib/asb",
		SigningKeyPEM:   "-----BEGIN PRIVATE KEY-----\nPEM-SECRET\n-----END PRIVATE KEY-----",
		SessionClientID: "asbplayer-extension",
		OIDCProviders: []config.OIDCProvider{{
			ID: "google", Name: "Google", Kind: "oidc", Issuer: "https://accounts.google.com",
			ClientID: "client-id", ClientSecret: "oidc-client-secret",
			Scopes: []string{"openid", "profile"},
		}},
	}
	slog.Info("server configuration", "config", cfg)
	raw := buf.String()
	for _, secret := range []string{
		"dbuser", "db-secret", "query-secret", "PEM-SECRET", "oidc-client-secret",
		"require",
	} {
		if strings.Contains(raw, secret) {
			t.Fatalf("configuration log contains secret %q: %s", secret, raw)
		}
	}
	var entry map[string]any
	if err := json.Unmarshal(buf.Bytes(), &entry); err != nil {
		t.Fatal(err)
	}
	logged, ok := entry["config"].(map[string]any)
	if !ok {
		t.Fatalf("config log missing group: %v", entry)
	}
	if logged["database_url"] != "postgres://db.example:5432/asb?sslmode=%5BREDACTED%5D&token=%5BREDACTED%5D" {
		t.Fatalf("database_url = %q", logged["database_url"])
	}
	if logged["signing_key_pem"] != "[REDACTED]" {
		t.Fatalf("signing_key_pem = %q", logged["signing_key_pem"])
	}
	providers, ok := logged["oidc_providers"].([]any)
	if !ok || len(providers) != 1 {
		t.Fatalf("oidc_providers = %v", logged["oidc_providers"])
	}
	provider := providers[0].(map[string]any)
	if provider["client_secret"] != "[REDACTED]" || provider["client_id"] != "client-id" {
		t.Fatalf("provider = %v", provider)
	}

	for _, rendered := range []string{
		fmt.Sprintf("%+v", cfg),
		fmt.Sprintf("%#v", cfg),
	} {
		for _, secret := range []string{"dbuser", "db-secret", "query-secret", "PEM-SECRET", "oidc-client-secret"} {
			if strings.Contains(rendered, secret) {
				t.Fatalf("formatted config contains secret %q: %s", secret, rendered)
			}
		}
	}
	encoded, err := json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{"dbuser", "db-secret", "query-secret", "PEM-SECRET", "oidc-client-secret"} {
		if strings.Contains(string(encoded), secret) {
			t.Fatalf("JSON config contains secret %q: %s", secret, encoded)
		}
	}
}
