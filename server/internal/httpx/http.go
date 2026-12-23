// Package httpx holds HTTP JSON error helpers and body checks shared by
// feature packages.
package httpx

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/asbplayer/asbplayer/server/internal/requestlog"
)

type APIError struct {
	Status int
	Code   string
	Desc   string
	Err    error
}

func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	message := e.Code + ": " + e.Desc
	if e.Err != nil {
		message += ": " + e.Err.Error()
	}
	return message
}

func (e *APIError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

func WriteJSONError(w http.ResponseWriter, status int, code, desc string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": code, "error_description": desc})
}

func WriteRequestError(w http.ResponseWriter, r *http.Request, err error) {
	requestlog.RecordError(r.Context(), err)
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) {
		WriteJSONError(w, http.StatusRequestEntityTooLarge, "invalid_request", "request body too large")
		return
	}
	WriteJSONError(w, http.StatusBadRequest, "invalid_request", "malformed JSON body")
}

func WriteResponseError(w http.ResponseWriter, r *http.Request, err error) {
	requestlog.RecordError(r.Context(), err)
	WriteJSONError(w, http.StatusInternalServerError, "server_error", "internal server error")
}

// WithJSONBodyChecks enforces a body size cap and rejects malformed/trailing
// JSON before the generated binder runs (encoding/json's Decoder ignores
// trailing values). Bodies are buffered because callers only use this for
// small JSON requests. Exact request paths in limits override the default cap.
func WithJSONBodyChecks(defaultLimit int64, limits map[string]int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Body != nil {
				limit := defaultLimit
				if override, ok := limits[r.URL.Path]; ok {
					limit = override
				}
				r.Body = http.MaxBytesReader(w, r.Body, limit)
				data, err := io.ReadAll(r.Body)
				if err != nil {
					WriteRequestError(w, r, err)
					return
				}
				if len(bytes.TrimSpace(data)) > 0 && !json.Valid(data) {
					WriteRequestError(w, r, errors.New("trailing data after JSON value"))
					return
				}
				r.Body = io.NopCloser(bytes.NewReader(data))
			}
			next.ServeHTTP(w, r)
		})
	}
}
