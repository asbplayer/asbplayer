package config

import (
	"os"
	"path/filepath"
	"testing"
)

func unsetenv(t *testing.T, key string) {
	t.Helper()
	t.Setenv(key, "")
	if err := os.Unsetenv(key); err != nil {
		t.Fatal(err)
	}
}

func TestLoadConfigEnvFromExplicitFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.env")
	if err := os.WriteFile(path, []byte(`
DOTENV_FILE_ONLY=from-file
DOTENV_EXISTING=from-file
`), 0o600); err != nil {
		t.Fatal(err)
	}
	unsetenv(t, "DOTENV_FILE_ONLY")
	t.Setenv("ENV_FILE", path)
	t.Setenv("DOTENV_EXISTING", "keep")
	if err := loadConfigEnv(); err != nil {
		t.Fatal(err)
	}
	if got := os.Getenv("DOTENV_FILE_ONLY"); got != "from-file" {
		t.Fatalf("DOTENV_FILE_ONLY = %q", got)
	}
	if got := os.Getenv("DOTENV_EXISTING"); got != "keep" {
		t.Fatalf("existing variable overridden: %q", got)
	}
}

func TestLoadConfigEnvMissingExplicitFile(t *testing.T) {
	t.Setenv("ENV_FILE", filepath.Join(t.TempDir(), "missing.env"))
	if err := loadConfigEnv(); err == nil {
		t.Fatal("missing ENV_FILE accepted")
	}
}

func TestLoadConfigEnvFallsBackToDotEnvLocal(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := os.WriteFile(".env.local", []byte("DOTENV_FALLBACK=from-local\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	unsetenv(t, "DOTENV_FALLBACK")
	t.Setenv("ENV_FILE", "")
	if err := loadConfigEnv(); err != nil {
		t.Fatal(err)
	}
	if got := os.Getenv("DOTENV_FALLBACK"); got != "from-local" {
		t.Fatalf("DOTENV_FALLBACK = %q", got)
	}
}

func TestLoadDotEnvFile(t *testing.T) {
	t.Setenv("DOTENV_EXISTING", "keep")
	path := filepath.Join(t.TempDir(), ".env.local")
	if err := os.WriteFile(path, []byte(`
# comment
DOTENV_EXISTING=override
DOTENV_NEW='http://localhost:3000/?view=settings&tab=account'
export DOTENV_EXPORTED=value
`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := loadDotEnvFile(path); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		os.Unsetenv("DOTENV_NEW")
		os.Unsetenv("DOTENV_EXPORTED")
	})
	if got := os.Getenv("DOTENV_EXISTING"); got != "keep" {
		t.Fatalf("existing env overridden: %q", got)
	}
	if got := os.Getenv("DOTENV_NEW"); got != "http://localhost:3000/?view=settings&tab=account" {
		t.Fatalf("DOTENV_NEW = %q", got)
	}
	if got := os.Getenv("DOTENV_EXPORTED"); got != "value" {
		t.Fatalf("DOTENV_EXPORTED = %q", got)
	}
}
