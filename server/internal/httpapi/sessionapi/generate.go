// Package sessionapi contains the oapi-codegen raw server types for the
// session and passkey endpoints. Regenerate with `go generate ./...` from the
// server directory.
package sessionapi

//go:generate go tool oapi-codegen -config oapi-codegen.yaml ../../../api/session.yaml
