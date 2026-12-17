// Command dialectgen renders dialect_sqlite.go and dialect_postgres.go from
// dialect.go.tmpl. Run via `go generate ./...` in server/.
package main

import (
	"fmt"
	"go/format"
	"os"
	"path/filepath"
	"strings"
)

type target struct {
	file        string
	dialect     string
	pkg         string
	suffix      string
	lockAccount string
	lockFamily  string
}

func main() {
	root := "."
	if len(os.Args) > 1 {
		root = os.Args[1]
	}
	raw, err := os.ReadFile(filepath.Join(root, "dialect.go.tmpl"))
	if err != nil {
		fatal(err)
	}
	targets := []target{
		{
			file: "dialect_sqlite.go", dialect: "sqlite", pkg: "sqlitedb", suffix: "Sq",
			lockAccount: "SELECT id FROM account WHERE id = ?",
			lockFamily:  "SELECT id FROM refresh_family WHERE id = ?",
		},
		{
			file: "dialect_postgres.go", dialect: "postgres", pkg: "pgdb", suffix: "Pg",
			lockAccount: "SELECT id FROM account WHERE id = $1 FOR UPDATE",
			lockFamily:  "SELECT id FROM refresh_family WHERE id = $1 FOR UPDATE",
		},
	}
	for _, t := range targets {
		out := strings.NewReplacer(
			"__PKG__", t.pkg,
			"__DIALECT__", t.dialect,
			"__SUFFIX__", t.suffix,
			"__LOCK_ACCOUNT_QUERY__", "`"+t.lockAccount+"`",
			"__LOCK_FAMILY_QUERY__", "`"+t.lockFamily+"`",
		).Replace(string(raw))
		formatted, err := format.Source([]byte(out))
		if err != nil {
			fatal(fmt.Errorf("format %s: %w", t.file, err))
		}
		if err := os.WriteFile(filepath.Join(root, t.file), formatted, 0o644); err != nil {
			fatal(err)
		}
	}
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "dialectgen:", err)
	os.Exit(1)
}
