// Package opsapi contains the oapi-codegen raw server types for health and
// readiness probes. Regenerate with `go generate ./...` from the server
// directory.
package opsapi

//go:generate go tool oapi-codegen -config oapi-codegen.yaml ../../../api/ops.yaml
