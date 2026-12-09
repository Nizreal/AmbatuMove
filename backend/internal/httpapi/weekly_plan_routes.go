package httpapi

import (
	"errors"
	"net/http"

	"github.com/ambatumove/core/internal/identity"
	"github.com/ambatumove/core/internal/weeklyplans"
)

func registerWeeklyPlanRoutes(mux *http.ServeMux, auth *identity.Service, service *weeklyplans.Service) {
	if auth == nil || service == nil {
		return
	}
	protect := func(handler http.HandlerFunc) http.HandlerFunc { return authenticated(auth, false, handler) }

	mux.HandleFunc("POST /api/v1/weekly-plans", protect(func(w http.ResponseWriter, r *http.Request) {
		var req weeklyplans.UpsertRequest
		if !decodeJSON(w, r, 64<<10, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		created, err := service.Create(r.Context(), p.UserID, req)
		switch {
		case errors.Is(err, weeklyplans.ErrInvalid):
			WriteError(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR", err.Error(), nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly plan could not be created.", nil)
		default:
			WriteSuccess(w, r, http.StatusCreated, created)
		}
	}))

	mux.HandleFunc("GET /api/v1/weekly-plans", protect(func(w http.ResponseWriter, r *http.Request) {
		limit, err := queryInt(r.URL.Query().Get("limit"), 20, 1, 100)
		if err != nil {
			WriteError(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "limit must be between 1 and 100.", nil)
			return
		}
		offset, err := queryInt(r.URL.Query().Get("offset"), 0, 0, 1000000)
		if err != nil {
			WriteError(w, r, http.StatusBadRequest, "VALIDATION_ERROR", "offset must be a non-negative integer.", nil)
			return
		}
		p, _ := bearerPrincipal(r, auth)
		items, total, err := service.List(r.Context(), p.UserID, limit, offset)
		if err != nil {
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly plans could not be loaded.", nil)
			return
		}
		WritePaginated(w, r, items, limit, offset, total)
	}))

	mux.HandleFunc("GET /api/v1/weekly-plans/{plan_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		plan, err := service.Get(r.Context(), p.UserID, r.PathValue("plan_id"), r.URL.Query().Get("week_start"))
		switch {
		case errors.Is(err, weeklyplans.ErrNotFound):
			WriteError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "Weekly plan was not found.", nil)
		case errors.Is(err, weeklyplans.ErrInvalid):
			WriteError(w, r, http.StatusBadRequest, "VALIDATION_ERROR", err.Error(), nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly plan could not be loaded.", nil)
		default:
			WriteSuccess(w, r, http.StatusOK, plan)
		}
	}))

	mux.HandleFunc("PATCH /api/v1/weekly-plans/{plan_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		var req weeklyplans.UpsertRequest
		if !decodeJSON(w, r, 64<<10, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		updated, err := service.Update(r.Context(), p.UserID, r.PathValue("plan_id"), req)
		switch {
		case errors.Is(err, weeklyplans.ErrNotFound):
			WriteError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "Weekly plan was not found.", nil)
		case errors.Is(err, weeklyplans.ErrVersion):
			WriteError(w, r, http.StatusPreconditionFailed, "VERSION_CONFLICT", "Weekly plan version has changed.", nil)
		case errors.Is(err, weeklyplans.ErrInvalid):
			WriteError(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR", err.Error(), nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly plan could not be updated.", nil)
		default:
			WriteSuccess(w, r, http.StatusOK, updated)
		}
	}))

	mux.HandleFunc("DELETE /api/v1/weekly-plans/{plan_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		err := service.Delete(r.Context(), p.UserID, r.PathValue("plan_id"))
		switch {
		case errors.Is(err, weeklyplans.ErrNotFound):
			WriteError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "Weekly plan was not found.", nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly plan could not be deleted.", nil)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	}))

	mux.HandleFunc("POST /api/v1/weekly-plans/{plan_id}/sessions/{date}/generate", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Seed *int64 `json:"seed,omitempty"`
		}
		if r.ContentLength > 0 && !decodeJSON(w, r, 4096, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		result, err := service.GenerateDay(r.Context(), p.UserID, r.PathValue("plan_id"), r.PathValue("date"), req.Seed)
		switch {
		case errors.Is(err, weeklyplans.ErrNotFound):
			WriteError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "Weekly plan was not found.", nil)
		case errors.Is(err, weeklyplans.ErrUnfeasible):
			WriteError(w, r, http.StatusUnprocessableEntity, "UNFEASIBLE_PLAN", "No compatible workout fits this scheduled day.", nil)
		case errors.Is(err, weeklyplans.ErrInvalid):
			WriteError(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR", err.Error(), nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Scheduled workout could not be generated.", nil)
		default:
			WriteSuccess(w, r, http.StatusOK, result)
		}
	}))

	mux.HandleFunc("PATCH /api/v1/weekly-plans/{plan_id}/sessions/{date}", protect(func(w http.ResponseWriter, r *http.Request) {
		var req weeklyplans.UpdateDayRequest
		if !decodeJSON(w, r, 4096, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		slot, err := service.UpdateDayStatus(r.Context(), p.UserID, r.PathValue("plan_id"), r.PathValue("date"), req)
		switch {
		case errors.Is(err, weeklyplans.ErrNotFound):
			WriteError(w, r, http.StatusNotFound, "RESOURCE_NOT_FOUND", "Weekly plan or workout log was not found.", nil)
		case errors.Is(err, weeklyplans.ErrInvalid):
			WriteError(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR", err.Error(), nil)
		case err != nil:
			WriteError(w, r, http.StatusInternalServerError, "INTERNAL_ERROR", "Weekly session status could not be updated.", nil)
		default:
			WriteSuccess(w, r, http.StatusOK, slot)
		}
	}))
}
