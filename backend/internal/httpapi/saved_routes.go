package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/ambatumove/core/internal/catalog"
	"github.com/ambatumove/core/internal/identity"
	"github.com/ambatumove/core/internal/planning"
	"github.com/ambatumove/core/internal/programs"
	"github.com/ambatumove/core/internal/saved"
)

func registerSavedRoutes(mux *http.ServeMux, catalogSvc *catalog.Service, planner *planning.Service, programmer *programs.Service, auth *identity.Service, store *saved.Service) {
	if auth == nil || store == nil {
		return
	}
	protect := func(handler http.HandlerFunc) http.HandlerFunc { return authenticated(auth, false, handler) }
	mux.HandleFunc("POST /api/v1/workouts", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Goal               string             `json:"goal"`
			WorkoutType        string             `json:"workout_type"`
			DurationMinutes    int                `json:"duration_minutes"`
			ExperienceLevel    string             `json:"experience_level"`
			Environment        string             `json:"environment"`
			Space              string             `json:"space,omitempty"`
			AvailableEquipment []string           `json:"available_equipment,omitempty"`
			Sections           []planning.Section `json:"sections"`
		}
		if !decodeJSON(w, r, 128<<10, &req) {
			return
		}
		goal := planning.NormalizeGoal(req.Goal)
		if !validWorkoutGoal(goal) || !validWorkoutType(req.WorkoutType) || req.DurationMinutes < 1 || req.DurationMinutes > 180 ||
			!validExperienceLevel(req.ExperienceLevel) || !validEnvironment(req.Environment) {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Manual workout fields are invalid.", nil)
			return
		}
		space := req.Space
		if space == "" {
			space = "medium"
		}
		if !validSpace(space) {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Manual workout space is invalid.", nil)
			return
		}
		totalSeconds, err := normalizeAndValidateSections(r.Context(), catalogSvc, req.Sections)
		if err != nil {
			WriteError(w, r, 422, "VALIDATION_ERROR", err.Error(), nil)
			return
		}
		equipment := append([]string(nil), req.AvailableEquipment...)
		if len(equipment) == 0 {
			equipment = []string{"bodyweight"}
		}
		session := planning.Session{
			Goal:        goal,
			WorkoutType: req.WorkoutType,
			Status:      "planned",
			Constraints: planning.SessionConstraints{
				DurationMinutes:    req.DurationMinutes,
				Environment:        req.Environment,
				AvailableEquipment: equipment,
				ExperienceLevel:    req.ExperienceLevel,
				Space:              space,
			},
			PlannedDurationSeconds:   req.DurationMinutes * 60,
			EstimatedDurationSeconds: totalSeconds,
			Sections:                 req.Sections,
			Warnings:                 []string{},
			Generation:               planning.Generation{AlgorithmVersion: "manual_v1", Seed: 0},
		}
		p, _ := bearerPrincipal(r, auth)
		created, saveErr := store.SaveWorkout(r.Context(), p.UserID, session)
		if saveErr != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Manual workout could not be saved.", nil)
			return
		}
		WriteSuccess(w, r, http.StatusCreated, created)
	}))
	mux.HandleFunc("GET /api/v1/workouts", protect(func(w http.ResponseWriter, r *http.Request) {
		limit, err := queryInt(r.URL.Query().Get("limit"), 20, 1, 100)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "limit must be between 1 and 100.", nil)
			return
		}
		offset, err := queryInt(r.URL.Query().Get("offset"), 0, 0, 1000000)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "offset must be a non-negative integer.", nil)
			return
		}
		p, _ := bearerPrincipal(r, auth)
		q := r.URL.Query()
		filters := saved.WorkoutFilters{Status: q.Get("status"), ProgramID: q.Get("program_id"), From: q.Get("from"), To: q.Get("to")}
		items, total, err := store.ListWorkouts(r.Context(), p.UserID, limit, offset, filters)
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 400, "VALIDATION_ERROR", "Workout filters are invalid.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workouts could not be loaded.", nil)
			return
		}
		WritePaginated(w, r, items, limit, offset, total)
	}))
	mux.HandleFunc("GET /api/v1/workouts/{workout_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		item, err := store.GetWorkout(r.Context(), p.UserID, r.PathValue("workout_id"))
		if errors.Is(err, saved.ErrNotFound) {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout could not be loaded.", nil)
			return
		}
		WriteSuccess(w, r, 200, item)
	}))
	mux.HandleFunc("GET /api/v1/workouts/{workout_id}/revisions", protect(func(w http.ResponseWriter, r *http.Request) {
		limit, err := queryInt(r.URL.Query().Get("limit"), 20, 1, 100)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "limit must be between 1 and 100.", nil)
			return
		}
		offset, err := queryInt(r.URL.Query().Get("offset"), 0, 0, 1000000)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "offset must be non-negative.", nil)
			return
		}
		p, _ := bearerPrincipal(r, auth)
		items, total, err := store.WorkoutRevisions(r.Context(), p.UserID, r.PathValue("workout_id"), limit, offset)
		if errors.Is(err, saved.ErrNotFound) {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 400, "VALIDATION_ERROR", "Revision pagination is invalid.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout revisions could not be loaded.", nil)
			return
		}
		WritePaginated(w, r, items, limit, offset, total)
	}))
	mux.HandleFunc("PATCH /api/v1/workouts/{workout_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ExpectedVersion int                 `json:"expected_version"`
			Status          string              `json:"status,omitempty"`
			Sections        *[]planning.Section `json:"sections,omitempty"`
		}
		if !decodeJSON(w, r, 128<<10, &req) {
			return
		}
		if req.Status == "" && req.Sections == nil {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Provide status or sections to update the workout.", nil)
			return
		}
		if req.Status != "" && req.Status != "planned" && req.Status != "cancelled" && req.Status != "in_progress" {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Only planned, in_progress, or cancelled status may be set.", nil)
			return
		}
		p, _ := bearerPrincipal(r, auth)
		id := r.PathValue("workout_id")
		v, err := store.GetWorkout(r.Context(), p.UserID, id)
		if err != nil {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if v.Status == "completed" || req.ExpectedVersion != v.Version {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Completed workout facts cannot be changed, or the version is stale.", nil)
			return
		}
		reason := "metadata"
		if req.Sections != nil {
			totalSeconds, secErr := normalizeAndValidateSections(r.Context(), catalogSvc, *req.Sections)
			if secErr != nil {
				WriteError(w, r, 422, "VALIDATION_ERROR", secErr.Error(), nil)
				return
			}
			v.Sections = *req.Sections
			v.EstimatedDurationSeconds = totalSeconds
			reason = "customization"
		}
		if req.Status != "" {
			v.Status = req.Status
		}
		updated, err := store.UpdateWorkout(r.Context(), p.UserID, id, v.Version, v, reason)
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Workout version has changed.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout could not be updated.", nil)
			return
		}
		WriteSuccess(w, r, 200, updated)
	}))
	mux.HandleFunc("DELETE /api/v1/workouts/{workout_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		err := store.ArchiveWorkout(r.Context(), p.UserID, r.PathValue("workout_id"))
		if errors.Is(err, saved.ErrNotFound) {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout could not be archived.", nil)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	mux.HandleFunc("POST /api/v1/workouts/{workout_id}/adapt", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Changes         planning.ConstraintChanges `json:"changes"`
			ExpectedVersion int                        `json:"expected_version"`
		}
		if !decodeJSON(w, r, 16<<10, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		current, err := store.GetWorkout(r.Context(), p.UserID, r.PathValue("workout_id"))
		if err != nil {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if req.ExpectedVersion != current.Version {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Workout version has changed.", nil)
			return
		}
		result, _, err := planner.AdaptPreview(r.Context(), current, req.Changes)
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(r.Context().Err(), context.DeadlineExceeded) {
			WriteError(w, r, http.StatusGatewayTimeout, "PLANNER_TIMEOUT", "Workout adaptation exceeded its configured time limit.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Workout cannot be adapted to the requested constraints.", nil)
			return
		}
		result.AdaptedWorkout.ID = current.ID
		updated, err := store.UpdateWorkout(r.Context(), p.UserID, r.PathValue("workout_id"), current.Version, result.AdaptedWorkout, "adaptation")
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Workout version has changed.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout could not be adapted.", nil)
			return
		}
		WriteSuccess(w, r, 200, updated)
	}))
	mux.HandleFunc("POST /api/v1/workouts/{workout_id}/items/{item_id}/replace", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ReplacementExerciseID string   `json:"replacement_exercise_id"`
			ExpectedVersion       int      `json:"expected_version"`
			UnavailableEquipment  []string `json:"unavailable_equipment,omitempty"`
		}
		if !decodeJSON(w, r, 4096, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		id := r.PathValue("workout_id")
		v, err := store.GetWorkout(r.Context(), p.UserID, id)
		if err != nil {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout was not found.", nil)
			return
		}
		if req.ExpectedVersion != v.Version {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Workout version has changed.", nil)
			return
		}
		originalID := ""
		found := false
		for si := range v.Sections {
			for ii := range v.Sections[si].Items {
				item := &v.Sections[si].Items[ii]
				if item.ItemID == r.PathValue("item_id") {
					originalID = item.ExerciseID
					found = true
				}
			}
		}
		if !found {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Workout item was not found.", nil)
			return
		}
		alternatives, altErr := planner.FindAlternatives(r.Context(), originalID, planning.AlternativeRequest{
			AvailableEquipment:   v.Constraints.AvailableEquipment,
			UnavailableEquipment: req.UnavailableEquipment,
			ExperienceLevel:      v.Constraints.ExperienceLevel,
			Environment:          v.Constraints.Environment,
			Space:                v.Constraints.Space,
			Goal:                 v.Goal,
			MaxResults:           10,
		})
		if errors.Is(altErr, context.DeadlineExceeded) || errors.Is(r.Context().Err(), context.DeadlineExceeded) {
			WriteError(w, r, http.StatusGatewayTimeout, "PLANNER_TIMEOUT", "Exercise substitution exceeded its configured time limit.", nil)
			return
		}
		if altErr != nil {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Replacement constraints could not be validated.", nil)
			return
		}
		compatible := false
		for _, candidate := range alternatives.Alternatives {
			if candidate.ExerciseID == req.ReplacementExerciseID {
				compatible = true
				break
			}
		}
		if !compatible {
			WriteError(w, r, 422, "INCOMPATIBLE_REPLACEMENT", "Replacement exercise is not compatible with the workout constraints.", nil)
			return
		}
		var replacementExercise *catalog.Exercise
		if catalogSvc != nil {
			if ex, exErr := catalogSvc.GetExercise(r.Context(), req.ReplacementExerciseID); exErr == nil {
				replacementExercise = &ex
			}
		}
		intensity := "moderate"
		if v.GenerationPreferences != nil && v.GenerationPreferences.Intensity != "" {
			intensity = v.GenerationPreferences.Intensity
		}
		totalSeconds := 0
		for si := range v.Sections {
			for ii := range v.Sections[si].Items {
				item := &v.Sections[si].Items[ii]
				if item.ItemID == r.PathValue("item_id") {
					item.ExerciseID = req.ReplacementExerciseID
					if replacementExercise != nil {
						_, hasReps := item.Prescription["reps"]
						_, hasDuration := item.Prescription["duration_seconds"]
						mismatch := (replacementExercise.MeasurementType == "duration" && !hasDuration) ||
							(replacementExercise.MeasurementType == "repetitions" && !hasReps)
						if mismatch || len(item.Prescription) == 0 {
							budget := item.EstimatedDurationSeconds
							if budget < 30 {
								budget = 180
							}
							prescription, est := planning.BuildPrescription(replacementExercise.ExerciseSummary, v.Constraints.ExperienceLevel, v.Goal, intensity, budget)
							item.Prescription = prescription
							item.EstimatedDurationSeconds = est
						}
					}
				}
				totalSeconds += item.EstimatedDurationSeconds
			}
		}
		v.EstimatedDurationSeconds = totalSeconds
		updated, err := store.UpdateWorkout(r.Context(), p.UserID, id, v.Version, v, "item_replacement")
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Workout version has changed.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Workout item could not be replaced.", nil)
			return
		}
		WriteSuccess(w, r, 200, updated)
	}))
	mux.HandleFunc("GET /api/v1/programs", protect(func(w http.ResponseWriter, r *http.Request) {
		limit, err := queryInt(r.URL.Query().Get("limit"), 20, 1, 100)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "limit must be between 1 and 100.", nil)
			return
		}
		offset, err := queryInt(r.URL.Query().Get("offset"), 0, 0, 1000000)
		if err != nil {
			WriteError(w, r, 400, "VALIDATION_ERROR", "offset must be a non-negative integer.", nil)
			return
		}
		p, _ := bearerPrincipal(r, auth)
		items, total, err := store.ListPrograms(r.Context(), p.UserID, limit, offset)
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Programs could not be loaded.", nil)
			return
		}
		WritePaginated(w, r, items, limit, offset, total)
	}))
	mux.HandleFunc("GET /api/v1/programs/{program_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		item, err := store.GetProgram(r.Context(), p.UserID, r.PathValue("program_id"))
		if errors.Is(err, saved.ErrNotFound) {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Program was not found.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Program could not be loaded.", nil)
			return
		}
		WriteSuccess(w, r, 200, item)
	}))
	mux.HandleFunc("POST /api/v1/programs/{program_id}/adapt", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Changes         planning.ConstraintChanges `json:"changes"`
			ExpectedVersion int                        `json:"expected_version"`
		}
		if !decodeJSON(w, r, 16<<10, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		id := r.PathValue("program_id")
		program, err := store.GetProgram(r.Context(), p.UserID, id)
		if err != nil {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Program was not found.", nil)
			return
		}
		if req.ExpectedVersion != program.Version {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Program version has changed.", nil)
			return
		}
		today := time.Now().UTC().Format("2006-01-02")
		changed := false
		for i := range program.Schedule {
			entry := &program.Schedule[i]
			if entry.Date < today || entry.Session == nil {
				continue
			}
			adapted, _, adaptErr := planner.AdaptPreview(r.Context(), *entry.Session, req.Changes)
			if errors.Is(adaptErr, context.DeadlineExceeded) || errors.Is(r.Context().Err(), context.DeadlineExceeded) {
				WriteError(w, r, http.StatusGatewayTimeout, "PLANNER_TIMEOUT", "Program adaptation exceeded its configured time limit.", nil)
				return
			}
			if adaptErr != nil {
				WriteError(w, r, 422, "UNFEASIBLE_PLAN", "A future session cannot satisfy the updated constraints.", nil)
				return
			}
			entry.Session = &adapted.AdaptedWorkout
			changed = true
		}
		if !changed {
			WriteError(w, r, 409, "NO_FUTURE_SESSIONS", "The program has no future sessions to adapt.", nil)
			return
		}
		updated, err := store.UpdateProgram(r.Context(), p.UserID, id, program.Version, program)
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Program version has changed.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Program could not be adapted.", nil)
			return
		}
		WriteSuccess(w, r, 200, updated)
	}))
	mux.HandleFunc("PATCH /api/v1/programs/{program_id}/schedule", protect(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ExpectedVersion int    `json:"expected_version"`
			FromDate        string `json:"from_date"`
			ToDate          string `json:"to_date"`
		}
		if !decodeJSON(w, r, 4096, &req) {
			return
		}
		p, _ := bearerPrincipal(r, auth)
		id := r.PathValue("program_id")
		program, err := store.GetProgram(r.Context(), p.UserID, id)
		if err != nil {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Program was not found.", nil)
			return
		}
		if req.ExpectedVersion != program.Version {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Program version has changed.", nil)
			return
		}
		from, e1 := time.Parse("2006-01-02", req.FromDate)
		to, e2 := time.Parse("2006-01-02", req.ToDate)
		if e1 != nil || e2 != nil || !to.After(from) || req.FromDate < time.Now().UTC().Format("2006-01-02") {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Schedule dates must identify a future session and a different target date.", nil)
			return
		}
		fromIndex, toIndex := -1, -1
		for i := range program.Schedule {
			if program.Schedule[i].Date == req.FromDate {
				fromIndex = i
			}
			if program.Schedule[i].Date == req.ToDate {
				toIndex = i
			}
		}
		if fromIndex < 0 || toIndex < 0 || program.Schedule[fromIndex].Session == nil || program.Schedule[toIndex].Session != nil {
			WriteError(w, r, 422, "VALIDATION_ERROR", "Move one scheduled workout onto an existing rest day in this program.", nil)
			return
		}
		program.Schedule[fromIndex], program.Schedule[toIndex] = program.Schedule[toIndex], program.Schedule[fromIndex]
		programStart, _ := time.Parse("2006-01-02", program.StartDate)
		for i := range program.Schedule {
			day, _ := time.Parse("2006-01-02", program.Schedule[i].Date)
			program.Schedule[i].Day = strings.ToLower(day.Weekday().String())
			program.Schedule[i].Week = int(day.Sub(programStart)/(7*24*time.Hour)) + 1
		}
		sort.Slice(program.Schedule, func(i, j int) bool { return program.Schedule[i].Date < program.Schedule[j].Date })
		updated, err := store.UpdateProgram(r.Context(), p.UserID, id, program.Version, program)
		if errors.Is(err, saved.ErrVersion) {
			WriteError(w, r, 412, "VERSION_CONFLICT", "Program version has changed.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Program schedule could not be updated.", nil)
			return
		}
		WriteSuccess(w, r, 200, updated)
	}))
	mux.HandleFunc("DELETE /api/v1/programs/{program_id}", protect(func(w http.ResponseWriter, r *http.Request) {
		p, _ := bearerPrincipal(r, auth)
		err := store.ArchiveProgram(r.Context(), p.UserID, r.PathValue("program_id"))
		if errors.Is(err, saved.ErrNotFound) {
			WriteError(w, r, 404, "RESOURCE_NOT_FOUND", "Program was not found.", nil)
			return
		}
		if err != nil {
			WriteError(w, r, 500, "INTERNAL_ERROR", "Program could not be archived.", nil)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	_ = programmer
}

func validWorkoutGoal(goal string) bool {
	switch goal {
	case "general_fitness", "strength", "hypertrophy", "endurance", "mobility", "active_recovery":
		return true
	default:
		return false
	}
}

func validWorkoutType(kind string) bool {
	switch kind {
	case "strength", "cardio", "mobility", "mixed":
		return true
	default:
		return false
	}
}

func validExperienceLevel(level string) bool {
	return level == "beginner" || level == "intermediate" || level == "advanced"
}

func validEnvironment(env string) bool {
	return env == "home" || env == "gym" || env == "indoor" || env == "outdoor"
}

func validSpace(space string) bool {
	return space == "small" || space == "medium" || space == "large" || space == "unrestricted"
}

func normalizeAndValidateSections(ctx context.Context, catalogSvc *catalog.Service, sections []planning.Section) (int, error) {
	if len(sections) == 0 {
		return 0, fmt.Errorf("sections must contain at least one section")
	}
	order := 0
	totalSeconds := 0
	for si := range sections {
		section := &sections[si]
		if section.Type != "warmup" && section.Type != "main" && section.Type != "cooldown" {
			return 0, fmt.Errorf("section type %q must be warmup, main, or cooldown", section.Type)
		}
		for ii := range section.Items {
			item := &section.Items[ii]
			if strings.TrimSpace(item.ExerciseID) == "" {
				return 0, fmt.Errorf("each workout item requires exercise_id")
			}
			if catalogSvc != nil {
				if _, err := catalogSvc.GetExercise(ctx, item.ExerciseID); err != nil {
					return 0, fmt.Errorf("exercise_id %q was not found", item.ExerciseID)
				}
			}
			order++
			if item.ItemID == "" {
				item.ItemID = fmt.Sprintf("wi_%03d", order)
			}
			if item.Order == 0 {
				item.Order = order
			}
			if item.Prescription == nil {
				item.Prescription = map[string]any{}
			}
			if item.EstimatedDurationSeconds <= 0 {
				item.EstimatedDurationSeconds = 120
			}
			totalSeconds += item.EstimatedDurationSeconds
		}
	}
	if order == 0 {
		return 0, fmt.Errorf("workout must contain at least one exercise item")
	}
	return totalSeconds, nil
}
