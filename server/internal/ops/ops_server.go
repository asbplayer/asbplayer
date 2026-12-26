// Package ops serves liveness and readiness probes.
package ops

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/asbplayer/asbplayer/server/internal/httpapi/common"
	"github.com/asbplayer/asbplayer/server/internal/httpapi/opsapi"
)

// HealthStore is the persistence check readiness probes need.
type HealthStore interface {
	Ping(ctx context.Context) error
}

// Handler implements the generated ops raw interface.
type Handler struct {
	health HealthStore
}

func New(st HealthStore) *Handler { return &Handler{health: st} }

func (h *Handler) Register(mux *http.ServeMux) {
	opsapi.HandlerWithOptions(h, opsapi.StdHTTPServerOptions{BaseRouter: mux})
}

func (h *Handler) GetHealthz(w http.ResponseWriter, _ *http.Request) {
	writeHealth(w)
}

func (h *Handler) GetReadyz(w http.ResponseWriter, r *http.Request) {
	if err := h.health.Ping(r.Context()); err != nil {
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	writeHealth(w)
}

func writeHealth(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(common.Health{Status: common.Ok})
}
