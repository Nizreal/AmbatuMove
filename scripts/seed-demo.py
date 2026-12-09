#!/usr/bin/env python3
"""Seed a demo-ready AmbatuMove user account via the live REST API."""

import argparse
import datetime as dt
import json
import sys
import urllib.error
import urllib.request
import uuid


def api_call(base_url, method, path, payload=None, token=None, headers=None):
    url = base_url.rstrip("/") + "/api/v1" + path
    body = None
    req_headers = {"Accept": "application/json"}
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        req_headers["Content-Type"] = "application/json"
    if token:
        req_headers["Authorization"] = f"Bearer {token}"
    if headers:
        req_headers.update(headers)

    req = urllib.request.Request(url, data=body, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"raw": raw}
        return err.code, parsed


def unwrap(resp):
    return resp.get("data", resp) if isinstance(resp, dict) else resp


def main():
    parser = argparse.ArgumentParser(description="Seed a demo-ready AmbatuMove account")
    parser.add_argument("--base", default="https://nizdri.stei.fun", help="Base URL of AmbatuMove API")
    parser.add_argument("--email", default="demo@ambatumove.id", help="Demo account email")
    parser.add_argument("--password", default="DemoPass123!", help="Demo account password")
    args = parser.parse_args()

    # 1. Register or login
    status, resp = api_call(
        args.base, "POST", "/auth/register", {"email": args.email, "password": args.password}
    )
    if status == 409:
        status, resp = api_call(
            args.base, "POST", "/auth/login", {"email": args.email, "password": args.password}
        )
    if status not in (200, 201):
        print(f"[FAIL] Auth failed ({status}): {resp}", file=sys.stderr)
        sys.exit(1)

    token = unwrap(resp)["access_token"]
    print(f"[OK] Authenticated as {args.email}")

    # 2. Fitness profile
    status, resp = api_call(
        args.base,
        "PUT",
        "/me/fitness-profile",
        {
            "goal": "hypertrophy",
            "experience_level": "intermediate",
            "preferred_activity_ids": [],
            "equipment": ["dumbbell", "barbell", "bench", "pull_up_bar", "cable_machine", "bodyweight"],
            "environment": "gym",
            "space": "large",
            "weight_kg": 70,
            "excluded_ids": [],
        },
        token=token,
    )
    if status not in (200, 204):
        print(f"[WARN] PUT /me/fitness-profile -> {status}: {resp}")
    else:
        print("[OK] Fitness profile configured (hypertrophy, intermediate, 70 kg)")

    # 3. Home equipment preset
    status, resp = api_call(
        args.base,
        "PUT",
        "/me/equipment",
        {"equipment": ["dumbbell", "bodyweight", "pull_up_bar", "resistance_band"]},
        token=token,
    )
    if status not in (200, 204):
        print(f"[WARN] PUT /me/equipment -> {status}: {resp}")
    else:
        print("[OK] Home equipment preset saved")

    # 4. Favorite Bandung gyms
    fav_ids = []
    status, gyms_resp = api_call(args.base, "GET", "/gyms?limit=2", token=token)
    if status == 200:
        gyms_data = unwrap(gyms_resp)
        items = gyms_data.get("items", gyms_data) if isinstance(gyms_data, dict) else gyms_data
        if isinstance(items, list):
            for gym in items[:2]:
                gid = gym.get("id")
                if gid:
                    st, _ = api_call(args.base, "POST", "/me/favorite-gyms", {"gym_id": gid}, token=token)
                    if st in (200, 201, 204):
                        fav_ids.append(gid)
    print(f"[OK] Favorited {len(fav_ids)} Bandung gyms: {', '.join(fav_ids) or 'none'}")

    # 5. Generate & save 3 ready-to-demo workouts
    workout_specs = [
        (
            "Gym Upper Strength (45m)",
            {
                "goal": "hypertrophy",
                "workout_type": "strength",
                "duration_minutes": 45,
                "experience_level": "intermediate",
                "environment": "gym",
                "equipment_source": "assumed_common_gym",
                "focus_muscles": ["chest", "back", "triceps"],
                "save": True,
                "seed": 101,
            },
        ),
        (
            "Home Bodyweight & Dumbbell (30m)",
            {
                "goal": "general_fitness",
                "workout_type": "strength",
                "duration_minutes": 30,
                "experience_level": "intermediate",
                "environment": "home",
                "equipment_source": "explicit",
                "available_equipment": ["dumbbell", "bodyweight", "pull_up_bar"],
                "save": True,
                "seed": 102,
            },
        ),
        (
            "Outdoor Cardio (30m)",
            {
                "goal": "endurance",
                "workout_type": "cardio",
                "duration_minutes": 30,
                "experience_level": "intermediate",
                "environment": "outdoor",
                "intensity": "moderate",
                "save": True,
                "seed": 103,
            },
        ),
    ]
    saved_workouts = []
    for label, payload in workout_specs:
        st, w_resp = api_call(args.base, "POST", "/workouts/generate", payload, token=token)
        if st in (200, 201):
            wid = unwrap(w_resp).get("id")
            saved_workouts.append(f"{label} ({wid})")
        else:
            print(f"[WARN] Workout '{label}' -> {st}: {w_resp}")
    print(f"[OK] Saved {len(saved_workouts)} workouts")

    # 6. Log 6 completed workouts over the last 10 days (last 4 consecutive days for streak + progression)
    now_utc = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=1)
    day_offsets = [9, 7, 3, 2, 1, 0]
    loads = [50, 50, 55, 55, 60, 60]
    logs_ok = 0
    for idx, (offset, load_kg) in enumerate(zip(day_offsets, loads)):
        started = now_utc - dt.timedelta(days=offset)
        finished = started + dt.timedelta(minutes=40)
        items = [
            {
                "exercise_id": "ex_barbell_bench_press",
                "performed_sets": [
                    {"reps": 10, "load_kg": load_kg},
                    {"reps": 10, "load_kg": load_kg},
                    {"reps": 10, "load_kg": load_kg},
                ],
                "perceived_effort": 7,
            },
            {
                "exercise_id": "ex_push_up",
                "performed_sets": [
                    {"reps": 12, "load_kg": 0},
                    {"reps": 12, "load_kg": 0},
                    {"reps": 12, "load_kg": 0},
                ],
                "perceived_effort": 6,
            },
        ]
        if idx % 2 == 1:
            items.append(
                {
                    "exercise_id": "act_walk_outdoor",
                    "actual_duration_seconds": 1200,
                    "actual_distance_km": 1.5,
                    "perceived_effort": 4,
                }
            )
        idem = f"demo-seed-log-{idx}-{uuid.uuid4().hex[:8]}"
        st, l_resp = api_call(
            args.base,
            "POST",
            "/workout-logs/manual",
            {
                "status": "completed",
                "started_at": started.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "finished_at": finished.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "notes": f"Demo workout session #{idx + 1}",
                "items": items,
            },
            token=token,
            headers={"Idempotency-Key": idem},
        )
        if st in (200, 201):
            logs_ok += 1
        else:
            print(f"[WARN] Log #{idx + 1} -> {st}: {l_resp}")
    print(f"[OK] Logged {logs_ok}/6 completed sessions (4-day active streak + progression data)")

    # 7. Create 1 Weekly Plan and generate its first training session
    plan_id = None
    st, p_resp = api_call(
        args.base,
        "POST",
        "/weekly-plans",
        {
            "name": "Demo Upper/Lower 4-Day",
            "goal": "hypertrophy",
            "split": "upper_lower",
            "training_days": ["monday", "wednesday", "friday", "saturday"],
            "session_duration_minutes": 45,
            "experience_level": "intermediate",
            "environment": "gym",
            "equipment_source": "assumed_common_gym",
            "intensity": "moderate",
            "timezone": "Asia/Jakarta",
        },
        token=token,
    )
    if st in (200, 201):
        plan = unwrap(p_resp)
        plan_id = plan.get("id")
        sessions = plan.get("sessions") or []
        gen_date = None
        for s in sessions:
            if isinstance(s, dict) and s.get("date"):
                gen_date = s["date"]
                break
        if plan_id and gen_date:
            gst, _ = api_call(
                args.base,
                "POST",
                f"/weekly-plans/{plan_id}/sessions/{gen_date}/generate",
                {},
                token=token,
            )
            if gst in (200, 201):
                print(f"[OK] Weekly plan '{plan_id}' created + session generated for {gen_date}")
            else:
                print(f"[OK] Weekly plan '{plan_id}' created (session generate status {gst})")
        else:
            print(f"[OK] Weekly plan '{plan_id}' created")
    else:
        print(f"[WARN] POST /weekly-plans -> {st}: {p_resp}")

    print("\n=== Demo Account Ready ===")
    print(f"Email    : {args.email}")
    print(f"Password : {args.password}")
    print(f"Workouts : {len(saved_workouts)} saved")
    print(f"Logs     : {logs_ok} completed")
    print(f"Gyms     : {len(fav_ids)} favorited")
    print(f"Plan ID  : {plan_id or 'none'}")


if __name__ == "__main__":
    main()
