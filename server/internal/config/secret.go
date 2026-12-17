package config

import (
	"encoding/json"
	"log/slog"
)

const redactedValue = "[REDACTED]"

// Secret is configuration material that must not appear in logs or formatted
// output. Use Reveal at the boundary where the raw value is required.
type Secret string

func (s Secret) Reveal() string { return string(s) }

func (s Secret) String() string {
	if s == "" {
		return ""
	}
	return redactedValue
}

func (s Secret) GoString() string { return s.String() }

func (s Secret) LogValue() slog.Value { return slog.StringValue(s.String()) }

func (s Secret) MarshalJSON() ([]byte, error) { return json.Marshal(s.String()) }

func (s Secret) MarshalText() ([]byte, error) { return []byte(s.String()), nil }

// DatabaseURL carries a connection URL whose credentials and query values
// must not appear in logs or formatted output.
type DatabaseURL string

func (d DatabaseURL) Reveal() string { return string(d) }

func (d DatabaseURL) String() string { return redactURL(string(d)) }

func (d DatabaseURL) GoString() string { return d.String() }

func (d DatabaseURL) LogValue() slog.Value { return slog.StringValue(d.String()) }

func (d DatabaseURL) MarshalJSON() ([]byte, error) { return json.Marshal(d.String()) }

func (d DatabaseURL) MarshalText() ([]byte, error) { return []byte(d.String()), nil }
