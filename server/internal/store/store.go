package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// ErrNotFound is returned when a lookup finds nothing.
var ErrNotFound = errors.New("store: not found")

// FlowMode selects what completing a flow establishes.
type FlowMode string

const (
	FlowModeLogin FlowMode = "login"
	FlowModeLink  FlowMode = "link"
)

// ScopeMode distinguishes default client grants (which follow the current
// client policy) from explicit scope subsets frozen at authorization time.
type ScopeMode string

const (
	ScopeModeDefault  ScopeMode = "default"
	ScopeModeExplicit ScopeMode = "explicit"
)

func parseScopeMode(raw string) (ScopeMode, error) {
	switch ScopeMode(raw) {
	case ScopeModeDefault:
		return ScopeModeDefault, nil
	case ScopeModeExplicit:
		return ScopeModeExplicit, nil
	default:
		return "", fmt.Errorf("store: invalid scope mode %q", raw)
	}
}

func parseFlowMode(raw string) (FlowMode, error) {
	switch FlowMode(raw) {
	case FlowModeLogin:
		return FlowModeLogin, nil
	case FlowModeLink:
		return FlowModeLink, nil
	default:
		return "", fmt.Errorf("store: invalid flow mode %q", raw)
	}
}

// Account is the persisted account row (created on first passkey/OIDC login).
type Account struct {
	ID             uuid.UUID
	CreatedAt      int64 // unix milliseconds
	LastActivityAt int64
}

// Store is the full persistence surface: lifecycle plus domain-feature ports
// (sessions, passkeys, sync, media) added as phases land.
type Store interface {
	Ping(ctx context.Context) error
	Close() error
}

var (
	_ Store = (*SQLStore)(nil)
)

func NowMs(t time.Time) int64 { return t.UnixMilli() }

func StrPtr(s string) *string { return &s }

func optionalUUIDString(id uuid.UUID) string {
	if id == uuid.Nil {
		return ""
	}
	return id.String()
}

func parseRequiredUUID(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, errors.New("store: empty uuid")
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return uuid.Nil, fmt.Errorf("store: invalid uuid %q: %w", raw, err)
	}
	return id, nil
}

func parseOptionalUUID(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}
	return parseRequiredUUID(raw)
}

func parseOptionalUUIDPtr(v sql.NullString) (*uuid.UUID, error) {
	if !v.Valid || v.String == "" {
		return nil, nil
	}
	id, err := parseRequiredUUID(v.String)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func nullUUID(id uuid.UUID) sql.NullString {
	if id == uuid.Nil {
		return sql.NullString{}
	}
	return sql.NullString{String: id.String(), Valid: true}
}

func nullUUIDPtr(id *uuid.UUID) sql.NullString {
	if id == nil {
		return sql.NullString{}
	}
	return sql.NullString{String: id.String(), Valid: true}
}
