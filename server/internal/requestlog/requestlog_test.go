package requestlog_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/requestlog"
)

func captureLogs(t *testing.T) *bytes.Buffer {
	t.Helper()
	old := slog.Default()
	buf := &bytes.Buffer{}
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })
	return buf
}

func decodeLogs(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var logs []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var entry map[string]any
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			t.Fatalf("log line %q: %v", line, err)
		}
		logs = append(logs, entry)
	}
	return logs
}

func TestMiddlewareLogsURLResponseAndErrorWithoutSensitiveData(t *testing.T) {
	buf := captureLogs(t)
	handler := requestlog.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body)
		requestlog.RecordError(r.Context(), errors.New("handler boom"))
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte("secret-response-payload"))
	}))
	req := httptest.NewRequest(
		http.MethodGet,
		"http://example.test/some/path?code=url-secret-code&state=url-secret-state",
		strings.NewReader("secret-request-payload"),
	)
	req.Header.Set("Authorization", "Bearer secret-header")
	req.RemoteAddr = "203.0.113.9:1234"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d", rec.Code)
	}

	logs := decodeLogs(t, buf)
	if len(logs) != 2 {
		t.Fatalf("logs = %v", logs)
	}
	wantURL := "/some/path?code=REDACTED&state=REDACTED"
	completion := logs[0]
	if completion["msg"] != "http request" || completion["method"] != "GET" || completion["url"] != wantURL ||
		completion["status"] != float64(http.StatusServiceUnavailable) || completion["bytes"] != float64(len("secret-response-payload")) {
		t.Fatalf("completion log = %v", completion)
	}
	errorLog := logs[1]
	if errorLog["msg"] != "http request error" || errorLog["error"] != "handler boom" ||
		errorLog["url"] != wantURL || errorLog["status"] != float64(http.StatusServiceUnavailable) {
		t.Fatalf("error log = %v", errorLog)
	}
	all := buf.String()
	for _, sensitive := range []string{
		"url-secret-code", "url-secret-state",
		"secret-request-payload", "secret-response-payload", "secret-header", "203.0.113.9",
	} {
		if strings.Contains(all, sensitive) {
			t.Fatalf("log contains %q: %s", sensitive, all)
		}
	}
}

func TestMiddlewareRecoversPanics(t *testing.T) {
	buf := captureLogs(t)
	handler := requestlog.Middleware(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("panic boom")
	}))
	req := httptest.NewRequest(http.MethodGet, "http://example.test/boom", nil)
	req.RemoteAddr = "203.0.113.9:1234"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusInternalServerError ||
		!strings.Contains(rec.Body.String(), `"error":"server_error"`) {
		t.Fatalf("panic response = %d %q", rec.Code, rec.Body.String())
	}
	logs := decodeLogs(t, buf)
	if len(logs) != 2 || logs[1]["error"] != "handler panic: panic boom" {
		t.Fatalf("panic logs = %v", logs)
	}
	if strings.Contains(buf.String(), "203.0.113.9") {
		t.Fatalf("log contains remote address: %s", buf.String())
	}
}
