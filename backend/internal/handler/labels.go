package handler

import (
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/inboxes/backend/internal/middleware"
	"github.com/inboxes/backend/internal/store"
)

type LabelHandler struct {
	Store store.Store
}

var systemLabels = map[string]bool{
	"inbox": true, "sent": true, "trash": true, "spam": true,
	"starred": true, "archive": true, "drafts": true,
}

// isReservedLabel returns true for system labels and internal "alias:" prefixed labels.
func isReservedLabel(label string) bool {
	return systemLabels[label] || strings.HasPrefix(label, "alias:")
}

func (h *LabelHandler) List(w http.ResponseWriter, r *http.Request) {
	claims := middleware.GetCurrentUser(r.Context())

	labels, err := h.Store.ListOrgLabels(r.Context(), claims.OrgID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list labels")
		return
	}
	writeJSON(w, http.StatusOK, labels)
}

func (h *LabelHandler) Create(w http.ResponseWriter, r *http.Request) {
	claims := middleware.GetCurrentUser(r.Context())

	var req struct {
		Name string `json:"name"`
	}
	if err := readJSON(r, &req); err != nil || req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if err := validateLength(req.Name, "label name", 100); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if isReservedLabel(req.Name) {
		writeError(w, http.StatusBadRequest, "cannot use system label name")
		return
	}

	id, err := h.Store.CreateOrgLabel(r.Context(), claims.OrgID, req.Name)
	if err != nil {
		writeError(w, http.StatusConflict, "label already exists")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{"id": id, "name": req.Name})
}

func (h *LabelHandler) Reorder(w http.ResponseWriter, r *http.Request) {
	claims := middleware.GetCurrentUser(r.Context())

	var req struct {
		Order []store.DomainOrder `json:"order"`
	}
	if err := readJSON(r, &req); err != nil || len(req.Order) == 0 {
		writeError(w, http.StatusBadRequest, "order is required")
		return
	}

	if err := h.Store.ReorderOrgLabels(r.Context(), claims.OrgID, req.Order); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to reorder labels")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *LabelHandler) Rename(w http.ResponseWriter, r *http.Request) {
	claims := middleware.GetCurrentUser(r.Context())
	labelID := chi.URLParam(r, "id")

	var req struct {
		Name string `json:"name"`
	}
	if err := readJSON(r, &req); err != nil || req.Name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	if err := validateLength(req.Name, "label name", 100); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if isReservedLabel(req.Name) {
		writeError(w, http.StatusBadRequest, "cannot use system label name")
		return
	}

	var renameErr error
	err := h.Store.WithTx(r.Context(), func(tx store.Store) error {
		_, renameErr = tx.RenameOrgLabel(r.Context(), labelID, claims.OrgID, req.Name)
		return renameErr
	})
	if renameErr != nil {
		writeError(w, http.StatusNotFound, "label not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to rename label")
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"id": labelID, "name": req.Name})
}

func (h *LabelHandler) Delete(w http.ResponseWriter, r *http.Request) {
	claims := middleware.GetCurrentUser(r.Context())
	labelID := chi.URLParam(r, "id")

	var deleteErr error
	err := h.Store.WithTx(r.Context(), func(tx store.Store) error {
		_, deleteErr = tx.DeleteOrgLabel(r.Context(), labelID, claims.OrgID)
		return deleteErr
	})
	if deleteErr != nil {
		writeError(w, http.StatusNotFound, "label not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to delete label")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
