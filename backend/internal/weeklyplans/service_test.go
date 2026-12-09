package weeklyplans

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/ambatumove/core/internal/catalog"
	"github.com/ambatumove/core/internal/planning"
	"github.com/ambatumove/core/internal/saved"
	"github.com/ambatumove/core/internal/storage"
	"github.com/ambatumove/core/migrations"
)

func newTestWeeklyPlans(t *testing.T) (*Service, string, string) {
	t.Helper()
	ctx := context.Background()
	db, err := storage.OpenSQLite(ctx, filepath.Join(t.TempDir(), "weekly.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err = storage.ApplyMigrations(ctx, db, migrations.FS); err != nil {
		t.Fatal(err)
	}
	if err = catalog.SeedReferenceData(ctx, db); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO users(id,email_normalized,password_hash,created_at) VALUES
		('u1','u1@example.test','hash','2026-01-01T00:00:00Z'),
		('u2','u2@example.test','hash','2026-01-01T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	catSvc := catalog.NewService(db)
	planner := planning.NewService(catSvc)
	savedSvc := saved.NewService(db)
	return NewService(db, planner, savedSvc), "u1", "u2"
}

func TestSplitValidationAndMuscleAssignment(t *testing.T) {
	svc, u1, _ := newTestWeeklyPlans(t)
	ctx := context.Background()

	if _, err := svc.Create(ctx, u1, UpsertRequest{
		Goal: "strength", Split: "push_pull_legs", TrainingDays: []string{"monday", "thursday"},
		SessionDurationMinutes: 30, ExperienceLevel: "beginner", Environment: "home",
	}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ErrInvalid for PPL with 2 days, got %v", err)
	}

	if _, err := svc.Create(ctx, u1, UpsertRequest{
		Goal: "strength", Split: "upper_lower", TrainingDays: []string{"monday"},
		SessionDurationMinutes: 30, ExperienceLevel: "beginner", Environment: "home",
	}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ErrInvalid for upper_lower with 1 day, got %v", err)
	}

	cardioPlan, err := svc.Create(ctx, u1, UpsertRequest{
		Goal: "endurance", Split: "cardio", TrainingDays: []string{"monday", "tuesday", "wednesday", "thursday", "friday"},
		SessionDurationMinutes: 25, ExperienceLevel: "beginner", Environment: "outdoor", Space: "unrestricted",
	})
	if err != nil {
		t.Fatalf("cardio 5-day create failed: %v", err)
	}
	if cardioPlan.Summary.PlannedSessions != 5 || len(cardioPlan.Days) != 7 {
		t.Fatalf("unexpected cardio week: summary=%+v days=%d", cardioPlan.Summary, len(cardioPlan.Days))
	}

	ppl, err := svc.Create(ctx, u1, UpsertRequest{
		Name: "PPL", Goal: "hypertrophy", Split: "push_pull_legs",
		TrainingDays:           []string{"friday", "monday", "wednesday"},
		SessionDurationMinutes: 35, ExperienceLevel: "intermediate", Environment: "gym",
		EquipmentSource: "assumed_common_gym",
	})
	if err != nil {
		t.Fatalf("PPL create failed: %v", err)
	}
	if !reflect.DeepEqual(ppl.TrainingDays, []string{"monday", "wednesday", "friday"}) {
		t.Fatalf("expected sorted training days, got %v", ppl.TrainingDays)
	}
	if ppl.Days[0].Focus != "push" || ppl.Days[1].Kind != "rest" || ppl.Days[2].Focus != "pull" || ppl.Days[4].Focus != "legs" {
		t.Fatalf("unexpected PPL slots: %+v", ppl.Days)
	}
}

func TestOnDemandGenerationWeekScopingAndOwnerIsolation(t *testing.T) {
	svc, u1, u2 := newTestWeeklyPlans(t)
	ctx := context.Background()

	plan, err := svc.Create(ctx, u1, UpsertRequest{
		Name: "Upper Lower", Goal: "strength", Split: "upper_lower",
		TrainingDays: []string{"monday", "thursday"}, SessionDurationMinutes: 30,
		ExperienceLevel: "beginner", Environment: "home", Timezone: "UTC",
	})
	if err != nil {
		t.Fatal(err)
	}

	// Rest day generation fails.
	if _, err := svc.GenerateDay(ctx, u1, plan.ID, "2026-12-08", nil); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ErrInvalid on rest day Tuesday, got %v", err)
	}

	// Training day Monday 2026-12-07 generates & persists workout.
	seed := int64(42)
	res, err := svc.GenerateDay(ctx, u1, plan.ID, "2026-12-07", &seed)
	if err != nil {
		t.Fatalf("GenerateDay failed: %v", err)
	}
	if res.Day.Status != "generated" || res.Day.WorkoutSessionID == nil || res.Workout.ID == nil {
		t.Fatalf("unexpected GenerateDay result: %+v", res)
	}

	// Link a completed workout log and mark completed.
	if _, err := svc.db.ExecContext(ctx, `INSERT INTO workout_logs(id,user_id,status,started_at,finished_at,items_json,created_at,source)
		VALUES('log_1','u1','completed','2026-12-07T10:00:00Z','2026-12-07T10:30:00Z','[]','2026-12-07T10:30:00Z','planned')`); err != nil {
		t.Fatal(err)
	}
	logID := "log_1"
	updatedDay, err := svc.UpdateDayStatus(ctx, u1, plan.ID, "2026-12-07", UpdateDayRequest{Status: "completed", WorkoutLogID: &logID})
	if err != nil || updatedDay.Status != "completed" || updatedDay.WorkoutLogID == nil || *updatedDay.WorkoutLogID != "log_1" {
		t.Fatalf("UpdateDayStatus failed: day=%+v err=%v", updatedDay, err)
	}

	// Same week reflects completed; next week is fresh ("scheduled").
	thisWeek, err := svc.Get(ctx, u1, plan.ID, "2026-12-07")
	if err != nil || thisWeek.Summary.CompletedSessions != 1 || thisWeek.Days[0].Status != "completed" {
		t.Fatalf("thisWeek=%+v err=%v", thisWeek.Summary, err)
	}
	nextWeek, err := svc.Get(ctx, u1, plan.ID, "2026-12-14")
	if err != nil || nextWeek.Summary.CompletedSessions != 0 || nextWeek.Days[0].Status != "scheduled" {
		t.Fatalf("nextWeek=%+v err=%v", nextWeek.Summary, err)
	}

	// Owner isolation.
	if _, err := svc.Get(ctx, u2, plan.ID, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound for other user, got %v", err)
	}
}
