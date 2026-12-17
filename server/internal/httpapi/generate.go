// Package httpapi contains the oapi-codegen-generated server types and
// routing wrappers for api/auth.yaml. Regenerate with `go generate ./...`
// from the server directory. api.gen.go is checked in for offline builds.
package httpapi

//go:generate go tool oapi-codegen -config oapi-codegen.yaml ../../api/auth.yaml
