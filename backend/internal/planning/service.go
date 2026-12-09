package planning

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	mathrand "math/rand"
	"sort"
	"strings"

	"github.com/ambatumove/core/internal/catalog"
	"github.com/ambatumove/core/internal/gyms"
)

var ErrInvalidRequest = errors.New("invalid workout request")
var ErrUnfeasible = errors.New("workout constraints cannot be satisfied")
var ErrNotFound = errors.New("exercise not found")

const algorithmVersion = "planner_v1"

type Service struct {
	catalog *catalog.Service
	gyms    gyms.InventoryProvider
}

func NewService(catalogService *catalog.Service, inventory ...gyms.InventoryProvider) *Service {
	service := &Service{catalog: catalogService}
	if len(inventory) > 0 {
		service.gyms = inventory[0]
	}
	return service
}

var assumedCommonGymEquipment = []string{
	"bodyweight", "dumbbell", "barbell", "flat_bench", "adjustable_bench",
	"cable_machine", "squat_rack", "pull_up_bar", "treadmill", "stationary_bike",
}

// NormalizeGoal maps client aliases such as "fitness" to canonical planner goals.
func NormalizeGoal(goal string) string {
	if goal == "fitness" {
		return "general_fitness"
	}
	return goal
}

func (s *Service) Generate(ctx context.Context, request GenerateRequest) (Session, *Failure, error) {
	if err := ctx.Err(); err != nil {
		return Session{}, nil, err
	}
	request.Goal = NormalizeGoal(request.Goal)
	if request.Space == "" {
		request.Space = defaultSpaceForEnvironment(request.Environment)
	}
	if err := validateRequest(request); err != nil {
		return Session{}, nil, err
	}
	seed, err := sessionSeed(request.Seed)
	if err != nil {
		return Session{}, nil, err
	}
	request.Seed = &seed
	warnings := make([]string, 0)
	equipmentAssumed := false
	if request.EquipmentSource == "assumed_common_gym" && request.GymID == "" {
		if len(request.AvailableEquipment) == 0 {
			request.AvailableEquipment = append([]string{}, assumedCommonGymEquipment...)
		}
		equipmentAssumed = true
		warnings = append(warnings, "Using assumed common gym equipment availability (not confirmed for a specific gym).")
	}
	if request.GymID != "" {
		if s.gyms == nil {
			return Session{}, nil, fmt.Errorf("%w: gym inventory service is unavailable", ErrInvalidRequest)
		}
		inventory, verification, err := s.gyms.AvailableEquipment(ctx, request.GymID)
		if err != nil {
			return Session{}, nil, fmt.Errorf("%w: gym_id does not identify a usable gym", ErrInvalidRequest)
		}
		inventorySet := makeSet(inventory)
		switch request.EquipmentSource {
		case "explicit":
			if request.AvailableEquipment == nil {
				return Session{}, nil, fmt.Errorf("%w: equipment_source explicit requires available_equipment", ErrInvalidRequest)
			}
			warnings = append(warnings, "Explicit equipment intentionally overrides the recorded gym inventory.")
		case "", "gym_inventory":
			if request.AvailableEquipment == nil {
				request.AvailableEquipment = inventory
			} else {
				intersection := make([]string, 0, len(request.AvailableEquipment))
				for _, id := range request.AvailableEquipment {
					if inventorySet[id] {
						intersection = append(intersection, id)
					} else {
						warnings = append(warnings, "Some requested equipment is not recorded in the selected gym inventory.")
					}
				}
				request.AvailableEquipment = intersection
			}
		}
		if verification != "verified" {
			warnings = append(warnings, "Gym inventory is not currently verified and does not describe live equipment availability.")
		}
	}
	available := makeSet(request.AvailableEquipment)
	available["bodyweight"] = true
	for _, item := range request.UnavailableEquipment {
		delete(available, item)
	}
	request.AvailableEquipment = make([]string, 0, len(available))
	for equipment := range available {
		request.AvailableEquipment = append(request.AvailableEquipment, equipment)
	}
	sort.Strings(request.AvailableEquipment)
	all, err := s.catalog.AllExercises(ctx)
	if err != nil {
		return Session{}, nil, err
	}
	blocked := makeSet(request.ExcludedExerciseIDs)
	preferred := makeSet(request.PreferredActivityIDs)
	filter := func(category string, applyFocus bool) []catalog.ExerciseSummary {
		items := make([]catalog.ExerciseSummary, 0)
		for _, exercise := range all {
			if ctx.Err() != nil {
				return nil
			}
			if exercise.Category != category || blocked[exercise.ID] || !levelAllowed(exercise.Difficulty, request.ExperienceLevel) || !spaceAllowed(exercise.MinimumSpace, request.Space) || !environmentAllowed(exercise.Environments, request.Environment) || !equipmentAllowed(exercise.RequiredEquipment, available) {
				continue
			}
			if applyFocus && len(request.FocusMuscles) > 0 && category != "cardio" && !hasAny(exercise.PrimaryMuscles, request.FocusMuscles) {
				continue
			}
			if category == "cardio" && len(preferred) > 0 && !preferred[exercise.ID] {
				continue
			}
			items = append(items, exercise)
		}
		return items
	}
	strength := preferConcreteExercises(filter("strength", true))
	mobility := preferConcreteExercises(filter("mobility", true))
	mobilityAll := preferConcreteExercises(filter("mobility", false))
	cardio := filter("cardio", false)
	if err := ctx.Err(); err != nil {
		return Session{}, nil, err
	}
	var candidates []catalog.ExerciseSummary
	switch request.WorkoutType {
	case "strength":
		candidates = strength
	case "mobility":
		candidates = mobility
	case "cardio":
		if len(request.FocusMuscles) > 0 {
			warnings = append(warnings, "Target muscle groups are ignored for cardio-only workouts.")
		}
		candidates = cardio
	case "mixed":
		if len(strength) == 0 || len(cardio) == 0 {
			missing := "strength_activity"
			if len(strength) > 0 {
				missing = "cardio_activity"
			}
			return Session{}, &Failure{Constraints: []string{missing}, Suggestions: []string{"Allow compatible strength equipment and a walking, running, or cycling activity", "Change the environment or workout duration"}}, ErrUnfeasible
		}
		candidates = append(append(append([]catalog.ExerciseSummary{}, strength...), cardio...), mobility...)
	}
	if len(candidates) == 0 {
		failed := []string{"compatible_activity"}
		suggestions := []string{"Allow more equipment or space", "Choose a compatible environment or activity"}
		if request.WorkoutType == "cardio" && len(preferred) > 0 {
			failed = append(failed, "preferred_activity")
		}
		return Session{}, &Failure{Constraints: failed, Suggestions: suggestions}, ErrUnfeasible
	}
	chooser := mathrand.New(mathrand.NewSource(seed))
	chooser.Shuffle(len(candidates), func(i, j int) { candidates[i], candidates[j] = candidates[j], candidates[i] })
	if err := ctx.Err(); err != nil {
		return Session{}, nil, err
	}
	return assemble(request, seed, chooser, candidates, strength, cardio, mobility, mobilityAll, warnings, equipmentAssumed), nil, nil
}

func validateRequest(request GenerateRequest) error {
	if !oneOf(request.Goal, "general_fitness", "strength", "hypertrophy", "endurance", "mobility", "active_recovery") ||
		!oneOf(request.WorkoutType, "strength", "cardio", "mobility", "mixed") ||
		request.DurationMinutes < 1 || request.DurationMinutes > 180 ||
		!oneOf(request.ExperienceLevel, "beginner", "intermediate", "advanced") ||
		!oneOf(request.Environment, "home", "gym", "indoor", "outdoor") {
		return ErrInvalidRequest
	}
	if request.Space == "" {
		request.Space = defaultSpaceForEnvironment(request.Environment)
	}
	if !oneOf(request.Space, "small", "medium", "large", "unrestricted") {
		return ErrInvalidRequest
	}
	if request.Intensity != "" && !oneOf(request.Intensity, "low", "moderate", "vigorous") {
		return ErrInvalidRequest
	}
	if request.EquipmentSource != "" && !oneOf(request.EquipmentSource, "explicit", "gym_inventory", "assumed_common_gym") {
		return ErrInvalidRequest
	}
	return nil
}

func assemble(request GenerateRequest, seed int64, chooser *mathrand.Rand, candidates, strength, cardio, mobility, mobilityAll []catalog.ExerciseSummary, warnings []string, equipmentAssumed bool) Session {
	duration := request.DurationMinutes * 60
	space := request.Space
	if space == "" {
		space = defaultSpaceForEnvironment(request.Environment)
	}
	intensity := request.Intensity
	if intensity == "" {
		intensity = "moderate"
	}
	sections := make([]Section, 0, 3)
	order := 0
	addTimed := func(section, exerciseID, intensity string, seconds int) {
		order++
		sections = appendSectionItem(sections, section, Item{ItemID: fmt.Sprintf("wi_%03d", order), ExerciseID: exerciseID, Order: order, Prescription: map[string]any{"duration_seconds": seconds, "intensity": intensity}, EstimatedDurationSeconds: seconds})
	}
	warm, cool := duration/10, duration/10
	if duration < 300 {
		warm, cool = 0, 0
	} else {
		if warm < 60 {
			warm = 60
		}
		if cool < 60 {
			cool = 60
		}
		if warm+cool >= duration {
			warm, cool = duration/5, duration/5
		}
	}
	preferEquipment := request.Environment == "gym" || hasNonBodyweight(request.AvailableEquipment)
	if request.WorkoutType == "cardio" {
		primary := selectCardioActivity(candidates, request.Environment, intensity, chooser)
		if len(mobilityAll) > 0 && warm > 0 && cool > 0 {
			warmID, coolID := selectWarmupCooldown(mobilityAll, candidates, request.FocusMuscles, "cardio", chooser)
			addTimed("warmup", warmID, "low", warm)
			addTimed("main", primary.ID, intensity, duration-warm-cool)
			addTimed("cooldown", coolID, "low", cool)
		} else if len(request.PreferredActivityIDs) == 0 && warm > 0 && cool > 0 && primary.ID == "act_run_outdoor" && hasExerciseID(candidates, "act_walk_outdoor") {
			addTimed("warmup", "act_walk_outdoor", "low", warm)
			addTimed("main", "act_run_outdoor", intensity, duration-warm-cool)
			addTimed("cooldown", "act_walk_outdoor", "low", cool)
		} else {
			addTimed("main", primary.ID, intensity, duration)
		}
	} else {
		warmID, coolID := selectWarmupCooldown(mobilityAll, candidates, request.FocusMuscles, request.WorkoutType, chooser)
		if warm > 0 {
			addTimed("warmup", warmID, "low", warm)
		}
		mainDuration := duration - warm - cool
		if request.WorkoutType == "mobility" {
			list := choosePool(mobility, candidates)
			count := min(len(list), min(8, max(1, mainDuration/120)))
			for i := 0; i < count; i++ {
				seconds := mainDuration / count
				addTimed("main", list[i].ID, "moderate", seconds)
			}
		} else if request.WorkoutType == "mixed" {
			// Reserve ~55% of main time for balanced compound strength work and ~45% for cardio.
			strengthBudget := max(1, (mainDuration*55)/100)
			sets, reps, rest := prescriptionTargets(request.ExperienceLevel, request.Goal, intensity)
			perItem := sets*reps*3 + (sets-1)*rest + 15
			targetCount := min(4, max(1, strengthBudget/max(1, perItem)))
			selected := selectStrengthExercises(strength, min(len(strength), targetCount), preferEquipment, chooser)
			for _, ex := range selected {
				addStrengthItem(&sections, &order, ex, request.ExperienceLevel, request.Goal, intensity, strengthBudget/len(selected))
			}
			cardioBudget := max(1, mainDuration-strengthBudget)
			addTimed("main", cardio[0].ID, intensity, cardioBudget)
		} else {
			pool := choosePool(strength, candidates)
			sets, reps, rest := prescriptionTargets(request.ExperienceLevel, request.Goal, intensity)
			perItem := sets*reps*3 + (sets-1)*rest + 15
			targetCount := min(8, max(1, mainDuration/max(1, perItem)))
			count := min(len(pool), targetCount)
			selected := selectStrengthExercises(pool, count, preferEquipment, chooser)
			for _, ex := range selected {
				addStrengthItem(&sections, &order, ex, request.ExperienceLevel, request.Goal, intensity, mainDuration/len(selected))
			}
		}
		if cool > 0 {
			addTimed("cooldown", coolID, "low", cool)
		}
	}
	sections = mergeSections(sections)
	total := 0
	for _, section := range sections {
		for _, item := range section.Items {
			total += item.EstimatedDurationSeconds
		}
	}
	if total > duration {
		sections, total = fitSections(sections, duration)
	}
	available := append([]string{}, request.AvailableEquipment...)
	return Session{
		ID: nil, Saved: false, Version: 1, Goal: request.Goal, WorkoutType: request.WorkoutType, Status: "planned",
		Constraints:            SessionConstraints{DurationMinutes: request.DurationMinutes, Environment: request.Environment, AvailableEquipment: available, UnavailableEquipment: request.UnavailableEquipment, EquipmentAssumed: equipmentAssumed, ExperienceLevel: request.ExperienceLevel, Space: space},
		PlannedDurationSeconds: duration, EstimatedDurationSeconds: total, Sections: sections,
		Warnings: warnings, Generation: Generation{AlgorithmVersion: algorithmVersion, Seed: seed},
		GenerationPreferences: &GenerationPreferences{
			FocusMuscles: append([]string(nil), request.FocusMuscles...), PreferredActivityIDs: append([]string(nil), request.PreferredActivityIDs...),
			ExcludedExerciseIDs: append([]string(nil), request.ExcludedExerciseIDs...), AvailableEquipment: append([]string(nil), request.AvailableEquipment...),
			AvailableEquipmentSet: request.AvailableEquipment != nil, EquipmentSource: request.EquipmentSource, GymID: request.GymID, Intensity: request.Intensity,
		},
	}
}

func (s *Service) AdaptPreview(ctx context.Context, workout Session, changes ConstraintChanges) (AdaptResult, *Failure, error) {
	if workout.Status != "planned" && workout.Status != "in_progress" {
		return AdaptResult{}, nil, fmt.Errorf("%w: only planned or in-progress sessions can be adapted", ErrInvalidRequest)
	}
	request := GenerateRequest{
		Goal: workout.Goal, WorkoutType: workout.WorkoutType, DurationMinutes: workout.Constraints.DurationMinutes,
		ExperienceLevel: workout.Constraints.ExperienceLevel, Environment: workout.Constraints.Environment,
		Space: workout.Constraints.Space, AvailableEquipment: append([]string{}, workout.Constraints.AvailableEquipment...),
		UnavailableEquipment: append([]string{}, workout.Constraints.UnavailableEquipment...), Seed: &workout.Generation.Seed,
	}
	if preferences := workout.GenerationPreferences; preferences != nil {
		request.FocusMuscles = append([]string(nil), preferences.FocusMuscles...)
		request.PreferredActivityIDs = append([]string(nil), preferences.PreferredActivityIDs...)
		request.ExcludedExerciseIDs = append([]string(nil), preferences.ExcludedExerciseIDs...)
		request.GymID = preferences.GymID
		request.EquipmentSource = preferences.EquipmentSource
		request.Intensity = preferences.Intensity
		if preferences.AvailableEquipmentSet {
			request.AvailableEquipment = append(make([]string, 0, len(preferences.AvailableEquipment)), preferences.AvailableEquipment...)
		}
	}
	if request.ExperienceLevel == "" {
		request.ExperienceLevel = "beginner"
	}
	if changes.DurationMinutes != nil {
		request.DurationMinutes = *changes.DurationMinutes
	}
	if changes.Goal != nil {
		request.Goal = *changes.Goal
	}
	if changes.WorkoutType != nil {
		request.WorkoutType = *changes.WorkoutType
	}
	if changes.ExperienceLevel != nil {
		request.ExperienceLevel = *changes.ExperienceLevel
	}
	if changes.Intensity != nil {
		request.Intensity = *changes.Intensity
	}
	if changes.Environment != "" {
		request.Environment = changes.Environment
	}
	if changes.Space != "" {
		request.Space = changes.Space
	}
	if changes.AvailableEquipment != nil {
		request.AvailableEquipment = append([]string{}, changes.AvailableEquipment...)
	}
	if changes.UnavailableEquipment != nil {
		request.UnavailableEquipment = append([]string{}, changes.UnavailableEquipment...)
	}
	if changes.FocusMuscles != nil {
		request.FocusMuscles = append([]string{}, changes.FocusMuscles...)
	}
	if changes.PreferredActivityIDs != nil {
		request.PreferredActivityIDs = append([]string{}, changes.PreferredActivityIDs...)
	}
	if changes.ExcludedExerciseIDs != nil {
		request.ExcludedExerciseIDs = append([]string{}, changes.ExcludedExerciseIDs...)
	}
	if changes.GymID != nil {
		request.GymID = *changes.GymID
	}
	if changes.EquipmentSource != nil {
		request.EquipmentSource = *changes.EquipmentSource
	}
	updated, failure, err := s.Generate(ctx, request)
	if err != nil {
		return AdaptResult{}, failure, err
	}
	type occurrenceKey struct{ section, exercise string }
	oldItems := make(map[occurrenceKey][]string)
	allOldIDs := make(map[string]bool)
	for _, section := range workout.Sections {
		for _, item := range section.Items {
			key := occurrenceKey{section: section.Type, exercise: item.ExerciseID}
			oldItems[key] = append(oldItems[key], item.ItemID)
			if item.ItemID != "" {
				allOldIDs[item.ItemID] = true
			}
		}
	}
	usedIDs := make(map[string]bool)
	matchedOldIDs := make(map[string]bool)
	newOrder := 0
	for si := range updated.Sections {
		for ii := range updated.Sections[si].Items {
			item := &updated.Sections[si].Items[ii]
			key := occurrenceKey{section: updated.Sections[si].Type, exercise: item.ExerciseID}
			matched := false
			for len(oldItems[key]) > 0 {
				oldID := oldItems[key][0]
				oldItems[key] = oldItems[key][1:]
				if oldID == "" || usedIDs[oldID] {
					continue
				}
				item.ItemID = oldID
				usedIDs[oldID] = true
				matchedOldIDs[oldID] = true
				matched = true
				break
			}
			if matched {
				continue
			}
			if !usedIDs[item.ItemID] && !allOldIDs[item.ItemID] {
				usedIDs[item.ItemID] = true
				continue
			}
			baseID := item.ItemID
			if baseID == "" {
				baseID = fmt.Sprintf("wi_%03d", item.Order)
			}
			for {
				newOrder++
				candidate := fmt.Sprintf("%s_adapt_%d", baseID, newOrder)
				if !usedIDs[candidate] && !allOldIDs[candidate] {
					item.ItemID = candidate
					usedIDs[candidate] = true
					break
				}
			}
		}
	}
	preserved, replaced := make([]string, 0), make([]string, 0)
	for _, section := range workout.Sections {
		for _, item := range section.Items {
			if matchedOldIDs[item.ItemID] {
				preserved = append(preserved, item.ItemID)
			} else if item.ItemID != "" {
				replaced = append(replaced, item.ItemID)
			}
		}
	}
	sort.Strings(preserved)
	sort.Strings(replaced)
	changesApplied := make([]string, 0, 5)
	if changes.DurationMinutes != nil && *changes.DurationMinutes != workout.Constraints.DurationMinutes {
		changesApplied = append(changesApplied, "duration_minutes")
	}
	if changes.Goal != nil && *changes.Goal != workout.Goal {
		changesApplied = append(changesApplied, "goal")
	}
	if changes.WorkoutType != nil && *changes.WorkoutType != workout.WorkoutType {
		changesApplied = append(changesApplied, "workout_type")
	}
	if changes.ExperienceLevel != nil && *changes.ExperienceLevel != workout.Constraints.ExperienceLevel {
		changesApplied = append(changesApplied, "experience_level")
	}
	if changes.Intensity != nil {
		changesApplied = append(changesApplied, "intensity")
	}
	if changes.Environment != "" && changes.Environment != workout.Constraints.Environment {
		changesApplied = append(changesApplied, "environment")
	}
	if changes.Space != "" && changes.Space != workout.Constraints.Space {
		changesApplied = append(changesApplied, "space")
	}
	if changes.AvailableEquipment != nil {
		changesApplied = append(changesApplied, "available_equipment")
	}
	if changes.UnavailableEquipment != nil {
		changesApplied = append(changesApplied, "unavailable_equipment")
	}
	if changes.FocusMuscles != nil {
		changesApplied = append(changesApplied, "focus_muscles")
	}
	if changes.PreferredActivityIDs != nil {
		changesApplied = append(changesApplied, "preferred_activity_ids")
	}
	if changes.ExcludedExerciseIDs != nil {
		changesApplied = append(changesApplied, "excluded_exercise_ids")
	}
	if changes.GymID != nil {
		changesApplied = append(changesApplied, "gym_id")
	}
	if changes.EquipmentSource != nil {
		changesApplied = append(changesApplied, "equipment_source")
	}
	var result AdaptResult
	result.OriginalSummary.ID = workout.ID
	result.OriginalSummary.Status = workout.Status
	result.OriginalSummary.WorkoutType = workout.WorkoutType
	result.OriginalSummary.EstimatedDurationSeconds = workout.EstimatedDurationSeconds
	result.AdaptedWorkout = updated
	result.ChangesApplied = changesApplied
	result.ReplacedItems = replaced
	result.Warnings = updated.Warnings
	_ = preserved
	if err := ctx.Err(); err != nil {
		return AdaptResult{}, nil, err
	}
	return result, nil, nil
}

func prescriptionTargets(level, goal, intensity string) (sets, reps, rest int) {
	rest = restSeconds(level)
	switch NormalizeGoal(goal) {
	case "strength":
		sets, reps, rest = 4, 6, rest+30
	case "hypertrophy":
		sets, reps = 4, 10
	case "endurance", "active_recovery":
		sets, reps, rest = 3, 15, max(30, rest-15)
	default:
		sets, reps = 3, 10
	}
	switch intensity {
	case "low":
		sets = max(2, sets-1)
		rest += 15
	case "vigorous":
		if NormalizeGoal(goal) == "strength" {
			sets = min(5, sets+1)
		} else {
			reps += 2
		}
		rest = max(30, rest-10)
	}
	return sets, reps, rest
}

// BuildPrescription computes an adaptive exercise prescription and estimated
// duration in seconds for either repetition-based or duration-based exercises.
func BuildPrescription(exercise catalog.ExerciseSummary, level, goal, intensity string, maxSeconds int) (map[string]any, int) {
	if maxSeconds < 15 {
		maxSeconds = 60
	}
	if exercise.MeasurementType == "duration" {
		sets := 3
		hold := 40
		rest := max(20, restSeconds(level)/2)
		switch intensity {
		case "low":
			sets, hold, rest = 2, 25, rest+10
		case "vigorous":
			sets, hold, rest = 4, 55, max(20, rest-10)
		}
		if level == "beginner" && hold > 35 {
			hold = 35
		}
		work := sets*hold + (sets-1)*rest
		for work > maxSeconds && sets > 1 {
			sets--
			work = sets*hold + (sets-1)*rest
		}
		if work > maxSeconds {
			hold = max(15, maxSeconds/sets)
			work = sets*hold + (sets-1)*rest
		}
		return map[string]any{"sets": sets, "duration_seconds": hold, "rest_seconds": rest}, work
	}
	sets, reps, rest := prescriptionTargets(level, goal, intensity)
	work := sets*reps*3 + (sets-1)*rest
	for work > maxSeconds && sets > 1 {
		sets--
		work = sets*reps*3 + (sets-1)*rest
	}
	if work > maxSeconds {
		reps = max(5, maxSeconds/3)
		work = sets*reps*3 + (sets-1)*rest
	}
	return map[string]any{"sets": sets, "reps": reps, "rest_seconds": rest, "load_kg": nil}, work
}

func addStrengthItem(sections *[]Section, order *int, exercise catalog.ExerciseSummary, level, goal, intensity string, maxSeconds int) {
	prescription, work := BuildPrescription(exercise, level, goal, intensity, maxSeconds)
	*order++
	item := Item{ItemID: fmt.Sprintf("wi_%03d", *order), ExerciseID: exercise.ID, Order: *order, Prescription: prescription, EstimatedDurationSeconds: work}
	*sections = appendSectionItem(*sections, "main", item)
}

func appendSectionItem(sections []Section, sectionType string, item Item) []Section {
	for i := range sections {
		if sections[i].Type == sectionType {
			sections[i].Items = append(sections[i].Items, item)
			return sections
		}
	}
	return append(sections, Section{Type: sectionType, Items: []Item{item}})
}

func mergeSections(sections []Section) []Section {
	order := map[string]int{"warmup": 0, "main": 1, "cooldown": 2}
	sort.SliceStable(sections, func(i, j int) bool { return order[sections[i].Type] < order[sections[j].Type] })
	return sections
}

func fitSections(sections []Section, duration int) ([]Section, int) {
	var total int
	for si := range sections {
		for ii := range sections[si].Items {
			total += sections[si].Items[ii].EstimatedDurationSeconds
		}
	}
	if total <= duration {
		return sections, total
	}
	for si := range sections {
		for ii := range sections[si].Items {
			item := &sections[si].Items[ii]
			if item.EstimatedDurationSeconds < 1 {
				continue
			}
			reduced := item.EstimatedDurationSeconds - (total - duration)
			if reduced < 30 {
				reduced = 30
			}
			total += reduced - item.EstimatedDurationSeconds
			item.EstimatedDurationSeconds = reduced
			if seconds, ok := item.Prescription["duration_seconds"]; ok {
				_ = seconds
				item.Prescription["duration_seconds"] = reduced
			}
			if total <= duration {
				return sections, total
			}
		}
	}
	return sections, duration
}

func (s *Service) FindAlternatives(ctx context.Context, originalID string, request AlternativeRequest) (Alternatives, error) {
	original, err := s.catalog.GetExercise(ctx, originalID)
	if err != nil {
		if errors.Is(err, catalog.ErrNotFound) {
			return Alternatives{}, ErrNotFound
		}
		return Alternatives{}, err
	}
	if request.MaxResults < 1 || request.MaxResults > 10 || !oneOf(request.ExperienceLevel, "beginner", "intermediate", "advanced") || !oneOf(request.Environment, "home", "gym", "indoor", "outdoor") {
		return Alternatives{}, ErrInvalidRequest
	}
	items, err := s.catalog.AllExercises(ctx)
	if err != nil {
		return Alternatives{}, err
	}
	equipmentList, err := s.catalog.ListEquipment(ctx, "")
	if err != nil {
		return Alternatives{}, err
	}
	equipmentByID := make(map[string]catalog.Equipment, len(equipmentList))
	for _, eq := range equipmentList {
		equipmentByID[eq.ID] = eq
	}
	available := makeSet(request.AvailableEquipment)
	available["bodyweight"] = true
	for _, id := range request.UnavailableEquipment {
		delete(available, id)
	}
	excluded := makeSet(request.ExcludedExerciseIDs)
	excluded[originalID] = true
	candidates := make([]Alternative, 0)
	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return Alternatives{}, err
		}
		if excluded[item.ID] || item.Category != original.Category || !levelAllowed(item.Difficulty, request.ExperienceLevel) || !spaceAllowed(item.MinimumSpace, request.Space) || !environmentAllowed(item.Environments, request.Environment) || !equipmentAllowed(item.RequiredEquipment, available) {
			continue
		}
		if request.MaxDurationSeconds > 0 && request.MaxDurationSeconds < 45 && item.MeasurementType == "repetitions" {
			_, est := BuildPrescription(item, request.ExperienceLevel, request.Goal, "low", request.MaxDurationSeconds)
			if est > request.MaxDurationSeconds {
				continue
			}
		}
		muscle := similarity(original.PrimaryMuscles, item.PrimaryMuscles)
		pattern := 0.0
		if original.MovementPattern == item.MovementPattern {
			pattern = 1
		} else if original.Category == "cardio" {
			pattern = 0.5
		}
		level := 1.0 - float64(abs(levelRank(original.Difficulty)-levelRank(item.Difficulty)))*0.5
		practical := 1.0
		if len(item.RequiredEquipment) > len(original.RequiredEquipment) {
			practical = 0.5
		}
		score := 0.35*muscle + 0.30*pattern + 0.20*level + 0.15*practical
		reason := "Compatible movement with similar target muscles and available equipment."
		tradeoffs := []string{}
		if muscle < 1 {
			tradeoffs = append(tradeoffs, "Targets a different muscle emphasis")
		}
		if pattern < 1 {
			tradeoffs = append(tradeoffs, "Uses a different movement pattern")
		}
		eqDetails := make([]catalog.Equipment, 0, len(item.RequiredEquipment))
		for _, eqID := range item.RequiredEquipment {
			if eq, ok := equipmentByID[eqID]; ok {
				eqDetails = append(eqDetails, eq)
			}
		}
		candidates = append(candidates, Alternative{
			ExerciseID:        item.ID,
			Name:              item.Name,
			MeasurementType:   item.MeasurementType,
			Score:             score,
			RequiredEquipment: item.RequiredEquipment,
			EquipmentDetails:  eqDetails,
			Reason:            reason,
			Tradeoffs:         tradeoffs,
		})
	}
	sort.Slice(candidates, func(i, j int) bool {
		if ctx.Err() != nil {
			return false
		}
		if candidates[i].Score == candidates[j].Score {
			return candidates[i].ExerciseID < candidates[j].ExerciseID
		}
		return candidates[i].Score > candidates[j].Score
	})
	if err := ctx.Err(); err != nil {
		return Alternatives{}, err
	}
	if len(candidates) > request.MaxResults {
		candidates = candidates[:request.MaxResults]
	}
	return Alternatives{OriginalExerciseID: originalID, Alternatives: candidates}, nil
}

func sessionSeed(seed *int64) (int64, error) {
	if seed != nil {
		return *seed, nil
	}
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return 0, err
	}
	return int64(binary.LittleEndian.Uint64(raw[:]) & 0x7fffffffffffffff), nil
}

func makeSet(values []string) map[string]bool {
	set := make(map[string]bool, len(values))
	for _, value := range values {
		set[value] = true
	}
	return set
}

func equipmentAllowed(required []string, available map[string]bool) bool {
	for _, id := range required {
		if !available[id] {
			return false
		}
	}
	return true
}

func environmentAllowed(values []string, requested string) bool {
	for _, value := range values {
		if value == requested || requested == "indoor" && (value == "home" || value == "gym") {
			return true
		}
	}
	return false
}

func spaceAllowed(minimum, requested string) bool {
	if minimum == "unrestricted" {
		return true
	}
	if requested == "" {
		requested = "medium"
	}
	return spaceRank(minimum) <= spaceRank(requested)
}

func spaceRank(space string) int {
	switch space {
	case "small":
		return 1
	case "medium":
		return 2
	case "large":
		return 3
	default:
		return 4
	}
}

func levelAllowed(difficulty, experience string) bool {
	return levelRank(difficulty) <= levelRank(experience)
}

func levelRank(level string) int {
	switch level {
	case "beginner":
		return 1
	case "intermediate":
		return 2
	case "advanced":
		return 3
	default:
		return 0
	}
}

func restSeconds(level string) int {
	switch level {
	case "beginner":
		return 60
	case "advanced":
		return 90
	default:
		return 75
	}
}

func choosePool(preferred, fallback []catalog.ExerciseSummary) []catalog.ExerciseSummary {
	if len(preferred) > 0 {
		return preferred
	}
	return fallback
}

func hasAny(a, b []string) bool {
	set := makeSet(a)
	for _, value := range b {
		if set[value] {
			return true
		}
	}
	return false
}

func similarity(a, b []string) float64 {
	if len(a) == 0 && len(b) == 0 {
		return 1
	}
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	common := 0
	set := makeSet(a)
	for _, item := range b {
		if set[item] {
			common++
		}
	}
	return float64(common) / float64(max(len(a), len(b)))
}

func oneOf(value string, allowed ...string) bool {
	for _, item := range allowed {
		if item == value {
			return true
		}
	}
	return false
}

func abs(value int) int {
	if value < 0 {
		return -value
	}
	return value
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

var _ = fmt.Sprintf

func preferConcreteExercises(items []catalog.ExerciseSummary) []catalog.ExerciseSummary {
	concrete := make([]catalog.ExerciseSummary, 0, len(items))
	for _, item := range items {
		if !strings.HasPrefix(item.ID, "act_") {
			concrete = append(concrete, item)
		}
	}
	if len(concrete) > 0 {
		return concrete
	}
	return items
}

func exerciseTier(pattern string) int {
	switch pattern {
	case "squat", "hip_hinge", "horizontal_push", "horizontal_pull", "vertical_push", "vertical_pull":
		return 1
	case "lunge", "single_leg", "loaded_carry", "power", "isometric_squat":
		return 2
	default:
		return 3
	}
}

func usesNonBodyweight(ex catalog.ExerciseSummary) bool {
	for _, eq := range ex.RequiredEquipment {
		if eq != "bodyweight" {
			return true
		}
	}
	return false
}

func hasNonBodyweight(equipment []string) bool {
	for _, eq := range equipment {
		if eq != "bodyweight" {
			return true
		}
	}
	return false
}

func hasExerciseID(items []catalog.ExerciseSummary, id string) bool {
	for _, item := range items {
		if item.ID == id {
			return true
		}
	}
	return false
}

var stapleExerciseBonus = map[string]bool{
	"ex_barbell_back_squat": true, "ex_barbell_bench_press": true, "ex_barbell_deadlift": true,
	"ex_barbell_row": true, "ex_rdl": true, "ex_barbell_overhead_press": true,
	"ex_barbell_hip_thrust": true, "ex_incline_barbell_bench_press": true, "ex_close_grip_bench_press": true,
	"ex_dumbbell_bench_press": true, "ex_incline_dumbbell_press": true, "ex_dumbbell_row": true,
	"ex_dumbbell_shoulder_press": true, "ex_arnold_press": true, "ex_bulgarian_split_squat": true,
	"ex_goblet_squat": true, "ex_dumbbell_rdl": true, "ex_pull_up": true, "ex_chin_up": true,
	"ex_chest_dip": true, "ex_lat_pulldown": true, "ex_cable_row": true, "ex_face_pull": true,
	"ex_cable_overhead_triceps_extension": true, "ex_hammer_curl": true, "ex_incline_dumbbell_curl": true,
	"ex_push_up": true, "ex_bodyweight_squat": true, "ex_plank": true, "ex_hanging_leg_raise": true,
}

func exerciseQualityScore(ex catalog.ExerciseSummary, preferEquipment bool) int {
	score := len(ex.PrimaryMuscles)
	if stapleExerciseBonus[ex.ID] {
		score += 2
	}
	if preferEquipment && usesNonBodyweight(ex) {
		score += 2
	}
	return score
}

func selectStrengthExercises(pool []catalog.ExerciseSummary, count int, preferEquipment bool, chooser *mathrand.Rand) []catalog.ExerciseSummary {
	if len(pool) == 0 || count <= 0 {
		return nil
	}
	if count >= len(pool) {
		count = len(pool)
	}
	type scoredEx struct {
		ex    catalog.ExerciseSummary
		score int
	}
	ranked := make([]scoredEx, len(pool))
	for i, ex := range pool {
		jitter := 0
		if chooser != nil {
			jitter = chooser.Intn(3)
		}
		ranked[i] = scoredEx{ex: ex, score: exerciseQualityScore(ex, preferEquipment) + jitter}
	}
	if chooser != nil {
		chooser.Shuffle(len(ranked), func(i, j int) { ranked[i], ranked[j] = ranked[j], ranked[i] })
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		ti, tj := exerciseTier(ranked[i].ex.MovementPattern), exerciseTier(ranked[j].ex.MovementPattern)
		if ti != tj {
			return ti < tj
		}
		return ranked[i].score > ranked[j].score
	})

	selected := make([]catalog.ExerciseSummary, 0, count)
	usedIdx := make([]bool, len(ranked))
	seenPattern := make(map[string]bool)
	for i, entry := range ranked {
		if len(selected) == count {
			break
		}
		if !seenPattern[entry.ex.MovementPattern] {
			seenPattern[entry.ex.MovementPattern] = true
			selected = append(selected, entry.ex)
			usedIdx[i] = true
		}
	}
	for i, entry := range ranked {
		if len(selected) == count {
			break
		}
		if !usedIdx[i] {
			selected = append(selected, entry.ex)
			usedIdx[i] = true
		}
	}
	sort.SliceStable(selected, func(i, j int) bool {
		return exerciseTier(selected[i].MovementPattern) < exerciseTier(selected[j].MovementPattern)
	})
	return selected
}

func selectWarmupCooldown(mobilityPool, fallback []catalog.ExerciseSummary, focusMuscles []string, workoutType string, chooser *mathrand.Rand) (string, string) {
	pool := mobilityPool
	if len(pool) == 0 {
		pool = fallback
	}
	if len(pool) == 0 {
		return "", ""
	}
	upperFocus := hasAny(focusMuscles, []string{"chest", "back", "shoulders", "biceps", "triceps", "forearms"})
	lowerFocus := workoutType == "cardio" || hasAny(focusMuscles, []string{"quadriceps", "hamstrings", "glutes", "calves"})

	score := func(ex catalog.ExerciseSummary) int {
		s := 0
		if upperFocus {
			switch ex.ID {
			case "ex_shoulder_circles", "ex_thoracic_rotation", "ex_cat_cow":
				s += 3
			}
		}
		if lowerFocus {
			switch ex.ID {
			case "ex_ankle_rock", "ex_hip_flexor_mobility", "ex_hamstring_mobility":
				s += 3
			}
		}
		if !upperFocus && !lowerFocus {
			switch ex.ID {
			case "ex_cat_cow", "ex_thoracic_rotation", "ex_hip_flexor_mobility", "ex_shoulder_circles":
				s += 2
			}
		}
		return s
	}

	ranked := append([]catalog.ExerciseSummary(nil), pool...)
	if chooser != nil {
		chooser.Shuffle(len(ranked), func(i, j int) { ranked[i], ranked[j] = ranked[j], ranked[i] })
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		return score(ranked[i]) > score(ranked[j])
	})
	warmID := ranked[0].ID
	coolID := warmID
	if len(ranked) > 1 {
		coolID = ranked[1].ID
	}
	return warmID, coolID
}

func defaultSpaceForEnvironment(env string) string {
	switch env {
	case "gym":
		return "large"
	case "outdoor":
		return "unrestricted"
	default:
		return "medium"
	}
}

func selectCardioActivity(candidates []catalog.ExerciseSummary, environment, intensity string, chooser *mathrand.Rand) catalog.ExerciseSummary {
	if len(candidates) == 1 {
		return candidates[0]
	}
	score := func(ex catalog.ExerciseSummary) int {
		s := 0
		if environment == "gym" && ex.ID != "act_marching_in_place" && ex.ID != "ex_outdoor_park_circuit" {
			s += 2
		}
		switch intensity {
		case "low":
			if ex.MovementPattern == "walking" || ex.ID == "act_marching_in_place" {
				s += 4
			} else if ex.MovementPattern == "cycling" {
				s += 2
			}
		case "vigorous":
			if ex.MovementPattern == "running" || ex.ID == "ex_rowing_machine_interval" {
				s += 4
			} else if ex.MovementPattern == "cycling" {
				s += 3
			}
		default:
			if ex.MovementPattern == "cycling" || ex.MovementPattern == "walking" || ex.ID == "ex_rowing_machine_interval" {
				s += 2
			}
		}
		return s
	}
	ranked := append([]catalog.ExerciseSummary(nil), candidates...)
	if chooser != nil {
		chooser.Shuffle(len(ranked), func(i, j int) { ranked[i], ranked[j] = ranked[j], ranked[i] })
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		return score(ranked[i]) > score(ranked[j])
	})
	return ranked[0]
}
