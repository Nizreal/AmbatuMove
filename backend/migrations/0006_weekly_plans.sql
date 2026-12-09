CREATE TABLE weekly_plans (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT '',
    goal TEXT NOT NULL,
    split TEXT NOT NULL CHECK (split IN ('full_body','upper_lower','push_pull_legs','cardio')),
    training_days_json TEXT NOT NULL,
    session_duration_minutes INTEGER NOT NULL CHECK (session_duration_minutes BETWEEN 1 AND 180),
    experience_level TEXT NOT NULL,
    environment TEXT NOT NULL,
    space TEXT NOT NULL DEFAULT 'medium',
    available_equipment_json TEXT NOT NULL,
    equipment_source TEXT NOT NULL DEFAULT '',
    gym_id TEXT NOT NULL DEFAULT '',
    intensity TEXT NOT NULL DEFAULT 'moderate',
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
);

CREATE INDEX idx_weekly_plans_owner ON weekly_plans(user_id, created_at DESC);

CREATE TABLE weekly_plan_sessions (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL REFERENCES weekly_plans(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_start TEXT NOT NULL,
    session_date TEXT NOT NULL,
    weekday TEXT NOT NULL,
    focus TEXT NOT NULL,
    focus_muscles_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','generated','in_progress','completed','skipped')),
    workout_session_id TEXT REFERENCES workout_sessions(id) ON DELETE SET NULL,
    workout_log_id TEXT REFERENCES workout_logs(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(plan_id, session_date)
);

CREATE INDEX idx_weekly_plan_sessions_week ON weekly_plan_sessions(plan_id, week_start, session_date);
