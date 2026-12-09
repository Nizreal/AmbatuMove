package weeklyplans

import "github.com/ambatumove/core/internal/planning"

type DaySlot struct {
	Date             string   `json:"date"`
	Weekday          string   `json:"weekday"`
	Kind             string   `json:"kind"`
	Focus            string   `json:"focus,omitempty"`
	FocusMuscles     []string `json:"focus_muscles,omitempty"`
	Status           string   `json:"status"`
	WorkoutSessionID *string  `json:"workout_session_id,omitempty"`
	WorkoutLogID     *string  `json:"workout_log_id,omitempty"`
}

type WeekSummary struct {
	PlannedSessions   int `json:"planned_sessions"`
	GeneratedSessions int `json:"generated_sessions"`
	CompletedSessions int `json:"completed_sessions"`
	SkippedSessions   int `json:"skipped_sessions"`
}

type Plan struct {
	ID                     string      `json:"id"`
	Name                   string      `json:"name"`
	Goal                   string      `json:"goal"`
	Split                  string      `json:"split"`
	TrainingDays           []string    `json:"training_days"`
	SessionDurationMinutes int         `json:"session_duration_minutes"`
	ExperienceLevel        string      `json:"experience_level"`
	Environment            string      `json:"environment"`
	Space                  string      `json:"space"`
	AvailableEquipment     []string    `json:"available_equipment"`
	EquipmentSource        string      `json:"equipment_source,omitempty"`
	GymID                  string      `json:"gym_id,omitempty"`
	Intensity              string      `json:"intensity"`
	Timezone               string      `json:"timezone"`
	Version                int         `json:"version"`
	CreatedAt              string      `json:"created_at"`
	UpdatedAt              string      `json:"updated_at"`
	WeekStart              string      `json:"week_start"`
	Days                   []DaySlot   `json:"days"`
	Summary                WeekSummary `json:"summary"`
}

type UpsertRequest struct {
	Name                   string   `json:"name,omitempty"`
	Goal                   string   `json:"goal"`
	Split                  string   `json:"split"`
	TrainingDays           []string `json:"training_days"`
	SessionDurationMinutes int      `json:"session_duration_minutes"`
	ExperienceLevel        string   `json:"experience_level"`
	Environment            string   `json:"environment"`
	Space                  string   `json:"space,omitempty"`
	AvailableEquipment     []string `json:"available_equipment,omitempty"`
	EquipmentSource        string   `json:"equipment_source,omitempty"`
	GymID                  string   `json:"gym_id,omitempty"`
	Intensity              string   `json:"intensity,omitempty"`
	Timezone               string   `json:"timezone,omitempty"`
	ExpectedVersion        int      `json:"expected_version,omitempty"`
}

type GenerateDayResult struct {
	Day     DaySlot          `json:"day"`
	Workout planning.Session `json:"workout"`
}

type UpdateDayRequest struct {
	Status       string  `json:"status"`
	WorkoutLogID *string `json:"workout_log_id,omitempty"`
}
