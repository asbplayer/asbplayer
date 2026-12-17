package config

import (
	"os"
	"path/filepath"
	"testing"
)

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
