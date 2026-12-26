package config

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"regexp"
	"strings"
)

// OIDCProvider is one external OIDC relying-party provider.
type OIDCProvider struct {
	ID                    string   `json:"id"`
	Name                  string   `json:"name,omitempty"`
	Kind                  string   `json:"kind,omitempty"` // oidc (default) or oauth2
	Issuer                string   `json:"issuer"`
	ClientID              string   `json:"client_id"`
	ClientSecret          Secret   `json:"-"`
	Scopes                []string `json:"scopes,omitempty"`
	AuthorizationEndpoint string   `json:"authorization_endpoint,omitempty"`
	TokenEndpoint         string   `json:"token_endpoint,omitempty"`
	UserinfoEndpoint      string   `json:"userinfo_endpoint,omitempty"`
	SubjectField          string   `json:"subject_field,omitempty"`
}

type oidcProvidersFile struct {
	Providers []OIDCProvider `json:"providers"`
}

var providerIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,31}$`)

func normalizeProviderIDEnv(id string) string {
	var b strings.Builder
	for _, r := range strings.ToUpper(id) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	return b.String()
}

func loadOIDCProviders(path string) ([]OIDCProvider, error) {
	if path == "" {
		return nil, nil
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read provider config: %w", err)
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	var file oidcProvidersFile
	if err := decoder.Decode(&file); err != nil {
		return nil, fmt.Errorf("parse provider config: %w", err)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return nil, fmt.Errorf("parse provider config: trailing data")
	}
	seenIDs := make(map[string]bool)
	seenEnv := make(map[string]string)
	for i := range file.Providers {
		provider := &file.Providers[i]
		if !providerIDPattern.MatchString(provider.ID) {
			return nil, fmt.Errorf("provider %q: invalid id", provider.ID)
		}
		if seenIDs[provider.ID] {
			return nil, fmt.Errorf("provider %q: duplicate id", provider.ID)
		}
		seenIDs[provider.ID] = true
		envPrefix := normalizeProviderIDEnv(provider.ID)
		if other, ok := seenEnv[envPrefix]; ok {
			return nil, fmt.Errorf("provider %q: id collides with %q for secret env naming", provider.ID, other)
		}
		seenEnv[envPrefix] = provider.ID

		secretEnv := "OIDC_" + envPrefix + "_CLIENT_SECRET"
		secretFileEnv := secretEnv + "_FILE"
		envSecret := os.Getenv(secretEnv)
		secretFile := os.Getenv(secretFileEnv)
		if envSecret != "" && secretFile != "" {
			return nil, fmt.Errorf("provider %q: set only one of %s or %s", provider.ID, secretEnv, secretFileEnv)
		}
		switch {
		case envSecret != "":
			provider.ClientSecret = Secret(envSecret)
		case secretFile != "":
			data, err := os.ReadFile(secretFile)
			if err != nil {
				return nil, fmt.Errorf("provider %q: read %s: %w", provider.ID, secretFileEnv, err)
			}
			secret := strings.TrimRight(string(data), "\r\n")
			if secret == "" {
				return nil, fmt.Errorf("provider %q: %s is empty", provider.ID, secretFile)
			}
			provider.ClientSecret = Secret(secret)
		default:
			return nil, fmt.Errorf("provider %q: set %s or %s", provider.ID, secretEnv, secretFileEnv)
		}
	}
	return NormalizeOIDCProviders(file.Providers)
}

// NormalizeOIDCProviders validates provider settings and fills defaults.
func NormalizeOIDCProviders(providers []OIDCProvider) ([]OIDCProvider, error) {
	out := make([]OIDCProvider, 0, len(providers))
	seen := make(map[string]bool)
	for _, provider := range providers {
		if !providerIDPattern.MatchString(provider.ID) {
			return nil, fmt.Errorf("provider %q: invalid id", provider.ID)
		}
		if seen[provider.ID] {
			return nil, fmt.Errorf("provider %q: duplicate id", provider.ID)
		}
		seen[provider.ID] = true
		if strings.TrimSpace(provider.ClientID) == "" {
			return nil, fmt.Errorf("provider %q: client_id required", provider.ID)
		}
		if provider.ClientSecret == "" {
			return nil, fmt.Errorf("provider %q: client secret required", provider.ID)
		}
		if provider.Name == "" {
			provider.Name = provider.ID
		}
		kind := provider.Kind
		if kind == "" {
			kind = "oidc"
		}
		if kind != "oidc" && kind != "oauth2" {
			return nil, fmt.Errorf("provider %q: unsupported kind %q", provider.ID, kind)
		}
		issuer := strings.TrimRight(strings.TrimSpace(provider.Issuer), "/")
		if issuer == "" {
			return nil, fmt.Errorf("provider %q: issuer required", provider.ID)
		}
		if !validProviderURL(issuer) {
			return nil, fmt.Errorf("provider %q: invalid issuer", provider.ID)
		}
		provider.Kind = kind
		provider.Issuer = issuer
		if kind == "oauth2" {
			for name, endpoint := range map[string]*string{
				"authorization_endpoint": &provider.AuthorizationEndpoint,
				"token_endpoint":         &provider.TokenEndpoint,
				"userinfo_endpoint":      &provider.UserinfoEndpoint,
			} {
				*endpoint = strings.TrimSpace(*endpoint)
				if *endpoint == "" || !validProviderURL(*endpoint) {
					return nil, fmt.Errorf("provider %q: valid %s required", provider.ID, name)
				}
			}
			if provider.SubjectField == "" {
				provider.SubjectField = "id"
			}
			if strings.ContainsAny(provider.SubjectField, " \t\r\n") {
				return nil, fmt.Errorf("provider %q: invalid subject_field", provider.ID)
			}
			if len(provider.Scopes) == 0 {
				return nil, fmt.Errorf("provider %q: scopes required for oauth2", provider.ID)
			}
		} else if len(provider.Scopes) == 0 {
			provider.Scopes = []string{"openid", "profile"}
		}
		seenScopes := make(map[string]bool)
		scopes := make([]string, 0, len(provider.Scopes))
		hasOpenID := false
		for _, scope := range provider.Scopes {
			scope = strings.TrimSpace(scope)
			if scope == "" || strings.ContainsAny(scope, " \t\r\n") {
				return nil, fmt.Errorf("provider %q: invalid scope", provider.ID)
			}
			if seenScopes[scope] {
				continue
			}
			seenScopes[scope] = true
			scopes = append(scopes, scope)
			if scope == "openid" {
				hasOpenID = true
			}
		}
		if kind == "oidc" && !hasOpenID {
			return nil, fmt.Errorf("provider %q: scopes must include openid", provider.ID)
		}
		provider.Scopes = scopes
		out = append(out, provider)
	}
	return out, nil
}

func validProviderURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	loopback := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"
	return u.Scheme == "https" || (u.Scheme == "http" && loopback)
}
