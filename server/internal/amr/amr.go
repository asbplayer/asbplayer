// Package amr defines the authentication method reference values issued by the server.
package amr

type Value string

const (
	WebAuthn Value = "webauthn"
	OIDC     Value = "oidc"
	OAuth2   Value = "oauth2"
	Password Value = "pwd"
)
