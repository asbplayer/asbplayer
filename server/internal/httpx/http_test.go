package httpx_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/asbplayer/asbplayer/server/internal/httpx"
)

func TestWithJSONBodyChecksRejectsOversizedBody(t *testing.T) {
	handler := httpx.WithJSONBodyChecks(4, nil)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Fatal("handler called for oversized body")
	}))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", strings.NewReader("12345")))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized body: %d %s", rec.Code, rec.Body.String())
	}
}
