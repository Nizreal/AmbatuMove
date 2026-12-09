package weeklyplans

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/ambatumove/core/internal/planning"
	"github.com/ambatumove/core/internal/saved"
)

var ErrInvalid = errors.New("invalid weekly plan request")
var ErrNotFound = errors.New("weekly plan not found")
var ErrVersion = errors.New("weekly plan version conflict")
var ErrUnfeasible = errors.New("weekly plan session cannot be generated")

var weekdayOrder = map[string]int{
	"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3,
	"friday": 4, "saturday": 5, "sunday": 6,
}

type Service struct {
	db      *sql.DB
	planner *planning.Service
	saved   *saved.Service
}

func NewService(db *sql.DB, planner *planning.Service, savedStore *saved.Service) *Service {
	return &Service{db: db, planner: planner, saved: savedStore}
}

func (s *Service) Create(ctx context.Context, userID string, req UpsertRequest) (Plan, error) {
	if err := normalizeAndValidateUpsert(&req); err != nil {
		return Plan{}, err
	}
	id, err := newID()
	if err != nil {
		return Plan{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	daysJSON, _ := json.Marshal(req.TrainingDays)
	eqJSON, _ := json.Marshal(req.AvailableEquipment)
	_, err = s.db.ExecContext(ctx, `INSERT INTO weekly_plans(
		id,user_id,name,goal,split,training_days_json,session_duration_minutes,
		experience_level,environment,space,available_equipment_json,equipment_source,
		gym_id,intensity,timezone,version,created_at,updated_at
	) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
		id, userID, req.Name, req.Goal, req.Split, string(daysJSON), req.SessionDurationMinutes,
		req.ExperienceLevel, req.Environment, req.Space, string(eqJSON), req.EquipmentSource,
		req.GymID, req.Intensity, req.Timezone, now, now,
	)
	if err != nil {
		return Plan{}, err
	}
	return s.Get(ctx, userID, id, "")
}

func (s *Service) List(ctx context.Context, userID string, limit, offset int) ([]Plan, int, error) {
	if limit < 1 || limit > 100 || offset < 0 || offset > 1000000 {
		return nil, 0, ErrInvalid
	}
	var total int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM weekly_plans WHERE user_id=? AND deleted_at IS NULL", userID).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id FROM weekly_plans WHERE user_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ? OFFSET ?`, userID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, 0, err
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	items := make([]Plan, 0, len(ids))
	for _, id := range ids {
		plan, err := s.Get(ctx, userID, id, "")
		if err != nil {
			return nil, 0, err
		}
		items = append(items, plan)
	}
	return items, total, nil
}

func (s *Service) Get(ctx context.Context, userID, planID, weekStartOverride string) (Plan, error) {
	plan, loc, err := s.loadPlanRow(ctx, userID, planID)
	if err != nil {
		return Plan{}, err
	}
	weekStart, err := resolveWeekStart(loc, weekStartOverride)
	if err != nil {
		return Plan{}, err
	}
	plan.WeekStart = weekStart.Format("2006-01-02")
	stored, err := s.loadWeekSessions(ctx, planID, plan.WeekStart)
	if err != nil {
		return Plan{}, err
	}
	plan.Days, plan.Summary = buildWeekSlots(plan, weekStart, stored)
	return plan, nil
}

func (s *Service) Update(ctx context.Context, userID, planID string, req UpsertRequest) (Plan, error) {
	if req.ExpectedVersion < 1 {
		return Plan{}, ErrVersion
	}
	if err := normalizeAndValidateUpsert(&req); err != nil {
		return Plan{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	daysJSON, _ := json.Marshal(req.TrainingDays)
	eqJSON, _ := json.Marshal(req.AvailableEquipment)
	res, err := s.db.ExecContext(ctx, `UPDATE weekly_plans SET
		name=?, goal=?, split=?, training_days_json=?, session_duration_minutes=?,
		experience_level=?, environment=?, space=?, available_equipment_json=?,
		equipment_source=?, gym_id=?, intensity=?, timezone=?, version=version+1, updated_at=?
		WHERE id=? AND user_id=? AND version=? AND deleted_at IS NULL`,
		req.Name, req.Goal, req.Split, string(daysJSON), req.SessionDurationMinutes,
		req.ExperienceLevel, req.Environment, req.Space, string(eqJSON),
		req.EquipmentSource, req.GymID, req.Intensity, req.Timezone, now,
		planID, userID, req.ExpectedVersion,
	)
	if err != nil {
		return Plan{}, err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return Plan{}, err
	}
	if affected == 0 {
		var exists int
		if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM weekly_plans WHERE id=? AND user_id=? AND deleted_at IS NULL", planID, userID).Scan(&exists); err != nil {
			return Plan{}, err
		}
		if exists == 0 {
			return Plan{}, ErrNotFound
		}
		return Plan{}, ErrVersion
	}
	return s.Get(ctx, userID, planID, "")
}

func (s *Service) Delete(ctx context.Context, userID, planID string) error {
	now := time.Now().UTC().Format(time.RFC3339Nano)
	res, err := s.db.ExecContext(ctx, "UPDATE weekly_plans SET deleted_at=?, updated_at=? WHERE id=? AND user_id=? AND deleted_at IS NULL", now, now, planID, userID)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) GenerateDay(ctx context.Context, userID, planID, dateStr string, seed *int64) (GenerateDayResult, error) {
	if s.planner == nil || s.saved == nil {
		return GenerateDayResult{}, fmt.Errorf("planner or saved service unavailable")
	}
	plan, loc, err := s.loadPlanRow(ctx, userID, planID)
	if err != nil {
		return GenerateDayResult{}, err
	}
	targetDate, err := time.ParseInLocation("2006-01-02", dateStr, loc)
	if err != nil {
		return GenerateDayResult{}, fmt.Errorf("%w: date must use YYYY-MM-DD", ErrInvalid)
	}
	weekday := strings.ToLower(targetDate.Weekday().String())
	trainingIdx := trainingDayIndex(plan.TrainingDays, weekday)
	if trainingIdx < 0 {
		return GenerateDayResult{}, fmt.Errorf("%w: %s is a rest day in this weekly plan", ErrInvalid, dateStr)
	}
	focus, workoutType, muscles := assignDayFocus(plan.Split, trainingIdx)
	var availEq []string
	if len(plan.AvailableEquipment) > 0 && plan.EquipmentSource != "gym_inventory" && plan.EquipmentSource != "assumed_common_gym" {
		availEq = append([]string(nil), plan.AvailableEquipment...)
	}
	genReq := planning.GenerateRequest{
		Goal:               plan.Goal,
		WorkoutType:        workoutType,
		DurationMinutes:    plan.SessionDurationMinutes,
		ExperienceLevel:    plan.ExperienceLevel,
		Environment:        plan.Environment,
		Space:              plan.Space,
		AvailableEquipment: availEq,
		FocusMuscles:       muscles,
		GymID:              plan.GymID,
		EquipmentSource:    plan.EquipmentSource,
		Intensity:          plan.Intensity,
		Seed:               seed,
	}
	session, failure, err := s.planner.Generate(ctx, genReq)
	if err != nil {
		if errors.Is(err, planning.ErrUnfeasible) {
			return GenerateDayResult{}, fmt.Errorf("%w: %v", ErrUnfeasible, failure)
		}
		if errors.Is(err, planning.ErrInvalidRequest) {
			return GenerateDayResult{}, fmt.Errorf("%w: %v", ErrInvalid, err)
		}
		return GenerateDayResult{}, err
	}
	savedSession, err := s.saved.SaveWorkout(ctx, userID, session)
	if err != nil {
		return GenerateDayResult{}, err
	}
	weekStart := mondayOf(targetDate).Format("2006-01-02")
	if err := s.upsertDayRecord(ctx, planID, userID, weekStart, dateStr, weekday, focus, muscles, "generated", savedSession.ID, nil); err != nil {
		return GenerateDayResult{}, err
	}
	slot := DaySlot{
		Date:             dateStr,
		Weekday:          weekday,
		Kind:             "training",
		Focus:            focus,
		FocusMuscles:     muscles,
		Status:           "generated",
		WorkoutSessionID: savedSession.ID,
	}
	return GenerateDayResult{Day: slot, Workout: savedSession}, nil
}

func (s *Service) UpdateDayStatus(ctx context.Context, userID, planID, dateStr string, req UpdateDayRequest) (DaySlot, error) {
	if req.Status != "scheduled" && req.Status != "generated" && req.Status != "in_progress" && req.Status != "completed" && req.Status != "skipped" {
		return DaySlot{}, fmt.Errorf("%w: invalid session status", ErrInvalid)
	}
	plan, loc, err := s.loadPlanRow(ctx, userID, planID)
	if err != nil {
		return DaySlot{}, err
	}
	targetDate, err := time.ParseInLocation("2006-01-02", dateStr, loc)
	if err != nil {
		return DaySlot{}, fmt.Errorf("%w: date must use YYYY-MM-DD", ErrInvalid)
	}
	weekday := strings.ToLower(targetDate.Weekday().String())
	trainingIdx := trainingDayIndex(plan.TrainingDays, weekday)
	if trainingIdx < 0 {
		return DaySlot{}, fmt.Errorf("%w: %s is a rest day in this weekly plan", ErrInvalid, dateStr)
	}
	if req.WorkoutLogID != nil && *req.WorkoutLogID != "" {
		var count int
		if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM workout_logs WHERE id=? AND user_id=?", *req.WorkoutLogID, userID).Scan(&count); err != nil {
			return DaySlot{}, err
		}
		if count == 0 {
			return DaySlot{}, ErrNotFound
		}
	}
	focus, _, muscles := assignDayFocus(plan.Split, trainingIdx)
	weekStart := mondayOf(targetDate).Format("2006-01-02")
	if err := s.upsertDayRecord(ctx, planID, userID, weekStart, dateStr, weekday, focus, muscles, req.Status, nil, req.WorkoutLogID); err != nil {
		return DaySlot{}, err
	}
	stored, err := s.loadWeekSessions(ctx, planID, weekStart)
	if err != nil {
		return DaySlot{}, err
	}
	rec := stored[dateStr]
	return DaySlot{
		Date:             dateStr,
		Weekday:          weekday,
		Kind:             "training",
		Focus:            focus,
		FocusMuscles:     muscles,
		Status:           rec.status,
		WorkoutSessionID: rec.workoutSessionID,
		WorkoutLogID:     rec.workoutLogID,
	}, nil
}

type storedDay struct {
	status           string
	workoutSessionID *string
	workoutLogID     *string
}

func (s *Service) loadPlanRow(ctx context.Context, userID, planID string) (Plan, *time.Location, error) {
	var p Plan
	var daysJSON, eqJSON string
	err := s.db.QueryRowContext(ctx, `SELECT id,name,goal,split,training_days_json,session_duration_minutes,
		experience_level,environment,space,available_equipment_json,equipment_source,gym_id,intensity,
		timezone,version,created_at,updated_at
		FROM weekly_plans WHERE id=? AND user_id=? AND deleted_at IS NULL`, planID, userID).Scan(
		&p.ID, &p.Name, &p.Goal, &p.Split, &daysJSON, &p.SessionDurationMinutes,
		&p.ExperienceLevel, &p.Environment, &p.Space, &eqJSON, &p.EquipmentSource, &p.GymID,
		&p.Intensity, &p.Timezone, &p.Version, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return Plan{}, nil, ErrNotFound
	}
	if err != nil {
		return Plan{}, nil, err
	}
	_ = json.Unmarshal([]byte(daysJSON), &p.TrainingDays)
	_ = json.Unmarshal([]byte(eqJSON), &p.AvailableEquipment)
	loc, err := time.LoadLocation(p.Timezone)
	if err != nil {
		loc = time.UTC
	}
	return p, loc, nil
}

func (s *Service) loadWeekSessions(ctx context.Context, planID, weekStart string) (map[string]storedDay, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT session_date,status,workout_session_id,workout_log_id FROM weekly_plan_sessions WHERE plan_id=? AND week_start=?`, planID, weekStart)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]storedDay{}
	for rows.Next() {
		var date, status string
		var sessionID, logID sql.NullString
		if err := rows.Scan(&date, &status, &sessionID, &logID); err != nil {
			return nil, err
		}
		var sid, lid *string
		if sessionID.Valid {
			v := sessionID.String
			sid = &v
		}
		if logID.Valid {
			v := logID.String
			lid = &v
		}
		out[date] = storedDay{status: status, workoutSessionID: sid, workoutLogID: lid}
	}
	return out, rows.Err()
}

func (s *Service) upsertDayRecord(ctx context.Context, planID, userID, weekStart, dateStr, weekday, focus string, muscles []string, status string, sessionID, logID *string) error {
	id, err := newID()
	if err != nil {
		return err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	musclesJSON, _ := json.Marshal(muscles)
	var sid, lid any
	if sessionID != nil && *sessionID != "" {
		sid = *sessionID
	}
	if logID != nil && *logID != "" {
		lid = *logID
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO weekly_plan_sessions(
		id,plan_id,user_id,week_start,session_date,weekday,focus,focus_muscles_json,status,workout_session_id,workout_log_id,created_at,updated_at
	) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
	ON CONFLICT(plan_id, session_date) DO UPDATE SET
		focus=excluded.focus,
		focus_muscles_json=excluded.focus_muscles_json,
		status=excluded.status,
		workout_session_id=COALESCE(excluded.workout_session_id, weekly_plan_sessions.workout_session_id),
		workout_log_id=COALESCE(excluded.workout_log_id, weekly_plan_sessions.workout_log_id),
		updated_at=excluded.updated_at`,
		id, planID, userID, weekStart, dateStr, weekday, focus, string(musclesJSON), status, sid, lid, now, now,
	)
	return err
}

func buildWeekSlots(plan Plan, weekStart time.Time, stored map[string]storedDay) ([]DaySlot, WeekSummary) {
	days := make([]DaySlot, 0, 7)
	var summary WeekSummary
	for i := 0; i < 7; i++ {
		d := weekStart.AddDate(0, 0, i)
		dateStr := d.Format("2006-01-02")
		weekday := strings.ToLower(d.Weekday().String())
		tIdx := trainingDayIndex(plan.TrainingDays, weekday)
		if tIdx < 0 {
			days = append(days, DaySlot{Date: dateStr, Weekday: weekday, Kind: "rest", Status: "rest"})
			continue
		}
		summary.PlannedSessions++
		focus, _, muscles := assignDayFocus(plan.Split, tIdx)
		slot := DaySlot{
			Date:         dateStr,
			Weekday:      weekday,
			Kind:         "training",
			Focus:        focus,
			FocusMuscles: muscles,
			Status:       "scheduled",
		}
		if rec, ok := stored[dateStr]; ok {
			slot.Status = rec.status
			slot.WorkoutSessionID = rec.workoutSessionID
			slot.WorkoutLogID = rec.workoutLogID
		}
		switch slot.Status {
		case "generated", "in_progress":
			summary.GeneratedSessions++
		case "completed":
			summary.CompletedSessions++
		case "skipped":
			summary.SkippedSessions++
		}
		days = append(days, slot)
	}
	return days, summary
}

func normalizeAndValidateUpsert(req *UpsertRequest) error {
	req.Name = strings.TrimSpace(req.Name)
	req.Goal = planning.NormalizeGoal(req.Goal)
	if req.Goal != "general_fitness" && req.Goal != "strength" && req.Goal != "hypertrophy" && req.Goal != "endurance" && req.Goal != "mobility" && req.Goal != "active_recovery" {
		return fmt.Errorf("%w: invalid goal", ErrInvalid)
	}
	if req.Split != "full_body" && req.Split != "upper_lower" && req.Split != "push_pull_legs" && req.Split != "cardio" {
		return fmt.Errorf("%w: invalid split", ErrInvalid)
	}
	if req.SessionDurationMinutes < 1 || req.SessionDurationMinutes > 180 {
		return fmt.Errorf("%w: session_duration_minutes must be between 1 and 180", ErrInvalid)
	}
	if req.ExperienceLevel != "beginner" && req.ExperienceLevel != "intermediate" && req.ExperienceLevel != "advanced" {
		return fmt.Errorf("%w: invalid experience_level", ErrInvalid)
	}
	if req.Environment != "home" && req.Environment != "gym" && req.Environment != "indoor" && req.Environment != "outdoor" {
		return fmt.Errorf("%w: invalid environment", ErrInvalid)
	}
	if req.Space == "" {
		switch req.Environment {
		case "gym":
			req.Space = "large"
		case "outdoor":
			req.Space = "unrestricted"
		default:
			req.Space = "medium"
		}
	}
	if req.Space != "small" && req.Space != "medium" && req.Space != "large" && req.Space != "unrestricted" {
		return fmt.Errorf("%w: invalid space", ErrInvalid)
	}
	if req.Intensity == "" {
		req.Intensity = "moderate"
	}
	if req.Intensity != "low" && req.Intensity != "moderate" && req.Intensity != "vigorous" {
		return fmt.Errorf("%w: invalid intensity", ErrInvalid)
	}
	if req.EquipmentSource != "" && req.EquipmentSource != "explicit" && req.EquipmentSource != "gym_inventory" && req.EquipmentSource != "assumed_common_gym" {
		return fmt.Errorf("%w: invalid equipment_source", ErrInvalid)
	}
	if req.Timezone == "" {
		req.Timezone = "Asia/Jakarta"
	}
	if _, err := time.LoadLocation(req.Timezone); err != nil {
		return fmt.Errorf("%w: invalid timezone", ErrInvalid)
	}
	seen := map[string]bool{}
	normalized := make([]string, 0, len(req.TrainingDays))
	for _, day := range req.TrainingDays {
		d := strings.ToLower(strings.TrimSpace(day))
		if _, ok := weekdayOrder[d]; !ok || seen[d] {
			return fmt.Errorf("%w: invalid or duplicate training day %q", ErrInvalid, day)
		}
		seen[d] = true
		normalized = append(normalized, d)
	}
	sort.Slice(normalized, func(i, j int) bool { return weekdayOrder[normalized[i]] < weekdayOrder[normalized[j]] })
	req.TrainingDays = normalized

	n := len(req.TrainingDays)
	switch req.Split {
	case "full_body":
		if n < 1 || n > 6 {
			return fmt.Errorf("%w: full_body split requires 1 to 6 training days", ErrInvalid)
		}
	case "upper_lower":
		if n < 2 || n > 6 {
			return fmt.Errorf("%w: upper_lower split requires 2 to 6 training days", ErrInvalid)
		}
	case "push_pull_legs":
		if n < 3 || n > 6 {
			return fmt.Errorf("%w: push_pull_legs split requires 3 to 6 training days", ErrInvalid)
		}
	case "cardio":
		if n < 1 || n > 7 {
			return fmt.Errorf("%w: cardio split requires 1 to 7 training days", ErrInvalid)
		}
	}
	return nil
}

func assignDayFocus(split string, trainingIndex int) (focus, workoutType string, muscles []string) {
	switch split {
	case "upper_lower":
		if trainingIndex%2 == 0 {
			return "upper", "strength", []string{"chest", "back", "shoulders", "biceps", "triceps"}
		}
		return "lower", "strength", []string{"quadriceps", "hamstrings", "glutes", "calves"}
	case "push_pull_legs":
		switch trainingIndex % 3 {
		case 0:
			return "push", "strength", []string{"chest", "shoulders", "triceps"}
		case 1:
			return "pull", "strength", []string{"back", "biceps", "forearms"}
		default:
			return "legs", "strength", []string{"quadriceps", "hamstrings", "glutes", "calves"}
		}
	case "cardio":
		return "cardio", "cardio", nil
	default:
		return "full_body", "strength", nil
	}
}

func trainingDayIndex(trainingDays []string, weekday string) int {
	for i, d := range trainingDays {
		if d == weekday {
			return i
		}
	}
	return -1
}

func resolveWeekStart(loc *time.Location, override string) (time.Time, error) {
	if override != "" {
		parsed, err := time.ParseInLocation("2006-01-02", override, loc)
		if err != nil {
			return time.Time{}, fmt.Errorf("%w: week_start must use YYYY-MM-DD", ErrInvalid)
		}
		return mondayOf(parsed), nil
	}
	return mondayOf(time.Now().In(loc)), nil
}

func mondayOf(t time.Time) time.Time {
	offset := (int(t.Weekday()) + 6) % 7
	d := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
	return d.AddDate(0, 0, -offset)
}

func newID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	raw[6] = (raw[6] & 0x0f) | 0x40
	raw[8] = (raw[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", raw[0:4], raw[4:6], raw[6:8], raw[8:10], raw[10:16]), nil
}
