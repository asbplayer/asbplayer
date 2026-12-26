// Package requestlog records request outcomes without logging payloads,
// headers, or client addresses.
package requestlog

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"sync"
	"time"
)

type stateKey struct{}

type state struct {
	mu  sync.Mutex
	err error
}

// RecordError attaches an error to a request's logging state. It is a no-op
// outside Middleware so handlers remain usable in isolation.
func RecordError(ctx context.Context, err error) {
	if err == nil {
		return
	}
	s, ok := ctx.Value(stateKey{}).(*state)
	if !ok {
		return
	}
	s.mu.Lock()
	if s.err == nil {
		s.err = err
	}
	s.mu.Unlock()
}

type responseRecorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (w *responseRecorder) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *responseRecorder) Write(p []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(p)
	w.bytes += n
	return n, err
}

func (w *responseRecorder) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// Middleware logs one completion line per request plus a separate error line
// when a handler error was recorded, a handler panicked, or the response was a
// 5xx. Query parameter values are redacted because callbacks carry codes and
// state. Only paths and query keys are logged.
func Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		reqState := &state{}
		recorder := &responseRecorder{ResponseWriter: w}
		ctx := context.WithValue(r.Context(), stateKey{}, reqState)
		var panicErr error
		func() {
			defer func() {
				if recovered := recover(); recovered != nil {
					panicErr = fmt.Errorf("handler panic: %v", recovered)
					if recorder.status == 0 {
						recorder.Header().Set("Content-Type", "application/json")
						recorder.WriteHeader(http.StatusInternalServerError)
						_, _ = recorder.Write([]byte(`{"error":"server_error","error_description":"internal server error"}`))
					}
				}
			}()
			next.ServeHTTP(recorder, r.WithContext(ctx))
		}()
		if recorder.status == 0 {
			recorder.status = http.StatusOK
		}

		loggedURL := redactedRequestURL(r.URL)
		attrs := []any{
			"method", r.Method,
			"url", loggedURL,
			"status", recorder.status,
			"bytes", recorder.bytes,
			"duration_ms", time.Since(start).Milliseconds(),
		}
		slog.Info("http request", attrs...)

		reqState.mu.Lock()
		recorded := reqState.err
		reqState.mu.Unlock()
		if panicErr != nil {
			recorded = panicErr
		}
		if recorded != nil {
			slog.Error("http request error", append(attrs, "error", recorded.Error())...)
		} else if recorder.status >= http.StatusInternalServerError {
			slog.Error("http request error", append(attrs, "error", "request failed with server error")...)
		}
	})
}

func redactedRequestURL(u *url.URL) string {
	if u == nil {
		return ""
	}
	clone := *u
	if clone.RawQuery != "" {
		query := clone.Query()
		for key := range query {
			query[key] = []string{"REDACTED"}
		}
		clone.RawQuery = query.Encode()
	}
	return clone.RequestURI()
}
