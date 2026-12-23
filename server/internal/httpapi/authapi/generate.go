// Package authapi contains the oapi-codegen raw server types for the
// authentication and session endpoints. Regenerate with `go generate ./...`
// from the server directory.
package authapi

//go:generate go tool oapi-codegen -config oapi-codegen.yaml ../../../api/auth.yaml
