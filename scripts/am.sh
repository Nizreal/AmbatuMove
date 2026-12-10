#!/usr/bin/env bash
set -Eeuo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
install_root=${AMBATUMOVE_INSTALL_ROOT:-/mnt/storage/ambatumove-deployment}
config_file=${AMBATUMOVE_CONFIG_FILE:-$install_root/config/ambatumove.env}
state_root="$install_root/state"
gateway_port=$(awk -F= '$1=="GATEWAY_PORT" {value=$2} END {print value}' "$config_file" 2>/dev/null || true)
gateway_port=${gateway_port:-18081}
data_dir=$(awk -F= '$1=="DATA_HOST_DIR" {value=$2} END {print value}' "$config_file" 2>/dev/null || true)
data_dir=${data_dir:-/mnt/storage/ambatumove}
core_container=${AMBATUMOVE_CORE_CONTAINER:-ambatumove-core-service-1}
gateway_container=${AMBATUMOVE_GATEWAY_CONTAINER:-ambatumove-gateway-1}
public_api=${AMBATUMOVE_PUBLIC_API:-https://nizdri.stei.fun}
integration_api=${AMBATUMOVE_INTEGRATION_API:-https://integration.nizreal.my.id}
default_scopes="catalog:read,gyms:read,calories:estimate,planner:preview"

show_help() {
  cat <<'EOF'
AmbatuMove STB CLI & Demo Helper (scripts/am.sh)

Usage:
  bash scripts/am.sh                   Launch interactive menu
  bash scripts/am.sh <command> [args]  Run a command directly

Commands:
  help                        Show this help message
  status                      Show active/previous version, container stats, and local /ready
  demo                        Run live end-to-end checks (STB + Integration Worker + Partners)
  deploy <version>            Pull latest git changes and deploy <version> (e.g. v0.1.15)
  rollback [version]          Roll back to previous (or specified) release version
  seed                        Dry-run and import exercises.json & gyms.json into production DB
  seed-demo [flags]           Create a demo-ready account (workouts, logs, streak, plan, fav gyms)
  wipe-users [--yes]          Delete all user accounts & activity data (keeps catalog, gyms, keys)
  backup                      Create and verify an online SQLite backup
  keys list                   List all partner API keys
  keys create <group> [scopes]
                              Create a partner API key (default: all 4 scopes)
                              Valid scopes: catalog:read,gyms:read,calories:estimate,planner:preview
  keys rotate <id>            Rotate an existing partner API key
  keys revoke <id>            Revoke an existing partner API key
  logs [core|gateway] [lines] Show recent container logs (default: core, 60 lines)
  smoke                       Run scripts/smoke-test.py against https://nizdri.stei.fun

Examples:
  bash scripts/am.sh status
  bash scripts/am.sh demo
  bash scripts/am.sh deploy v0.1.17
  bash scripts/am.sh keys create AmbatuFit
  bash scripts/am.sh keys create AmbatuFit catalog:read,gyms:read
EOF
}

cmd_status() {
  echo "=== Release State ==="
  echo "current-version : $(cat "$state_root/current-version" 2>/dev/null || echo 'none')"
  echo "previous-version: $(cat "$state_root/previous-version" 2>/dev/null || echo 'none')"
  echo ""
  echo "=== Containers ==="
  docker ps --filter "name=ambatumove-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  echo ""
  echo "=== Resource Usage ==="
  docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" "$core_container" "$gateway_container" 2>/dev/null || true
  echo ""
  echo "=== Local Health ==="
  curl -fsS "http://127.0.0.1:$gateway_port/health" && echo "" || echo "local /health failed"
  curl -fsS "http://127.0.0.1:$gateway_port/ready" && echo "" || echo "local /ready failed"
}

check_http() {
  local label=$1 method=$2 url=$3 body=${4:-}
  local out code
  if [[ -n $body ]]; then
    out=$(curl -sS -w "\n%{http_code}" -X "$method" "$url" -H "Content-Type: application/json" -d "$body" --max-time 12 || true)
  else
    out=$(curl -sS -w "\n%{http_code}" -X "$method" "$url" --max-time 12 || true)
  fi
  code=$(printf '%s' "$out" | tail -n 1)
  if [[ $code =~ ^2[0-9][0-9]$ ]]; then
    printf '[PASS] %-34s HTTP %s\n' "$label" "$code"
  else
    printf '[FAIL] %-34s HTTP %s\n' "$label" "${code:-ERR}"
  fi
}

cmd_demo() {
  echo "=== AmbatuMove Live Demo Checks ==="
  check_http "STB /health" GET "$public_api/health"
  check_http "STB /ready" GET "$public_api/ready"
  check_http "STB /gyms" GET "$public_api/api/v1/gyms"
  check_http "STB /exercises" GET "$public_api/api/v1/exercises?limit=1"
  check_http "STB /workouts/generate" POST "$public_api/api/v1/workouts/generate" '{"goal":"strength","workout_type":"strength","duration_minutes":30,"experience_level":"beginner","environment":"gym","equipment_source":"assumed_common_gym","save":false,"seed":42}'
  check_http "Integration /health" GET "$integration_api/health"
  check_http "Integration /docs" GET "$integration_api/docs"
  check_http "AmbatuNourish generic-estimate" POST "$integration_api/api/v1/nutrition/products/generic-estimate" '{"query":"Mi Kocok"}'
  check_http "AmbatuFit professionals" GET "$integration_api/api/v1/professionals?specialty=doctor"
  check_http "Combined post-workout-nutrition" POST "$integration_api/api/v1/combined/post-workout-nutrition" '{"activity":"walking","intensity":"moderate","duration_minutes":30,"weight_kg":70,"query":"Mi Kocok"}'
  check_http "Combined safe-workout-guidance" POST "$integration_api/api/v1/combined/safe-workout-guidance" '{"symptom":"nyeri lutut ringan","goal":"strength","workout_type":"strength","duration_minutes":30,"experience_level":"beginner","environment":"gym","equipment_source":"assumed_common_gym"}'
}

cmd_deploy() {
  local ver=${1:-}
  [[ -n $ver ]] || { echo "Usage: $0 deploy <version>" >&2; exit 2; }
  cd "$repo_root"
  git pull
  bash deploy/deploy-release.sh deploy "$ver"
}

cmd_rollback() {
  cd "$repo_root"
  if [[ -n ${1:-} ]]; then
    bash deploy/deploy-release.sh rollback "$1"
  else
    bash deploy/deploy-release.sh rollback
  fi
}

cmd_seed() {
  cd "$repo_root"
  echo "Dry-run validating exercises.json and gyms.json..."
  docker exec -i "$core_container" /app/server admin exercise import --file /dev/stdin --dry-run < backend/data/exercises.json
  docker exec -i "$core_container" /app/server admin gym import --file /dev/stdin --dry-run < backend/data/gyms.json
  echo "Importing into production SQLite..."
  docker exec -i "$core_container" /app/server admin exercise import --file /dev/stdin < backend/data/exercises.json
  docker exec -i "$core_container" /app/server admin gym import --file /dev/stdin < backend/data/gyms.json
}

cmd_backup() {
  local ts path
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  path="/data/backups/manual-$ts.sqlite"
  docker exec "$core_container" /app/server backup --output "$path"
  docker exec "$core_container" /app/server verify-backup --path "$path"
}

cmd_keys() {
  local sub=${1:-}
  case "$sub" in
    list)
      docker exec "$core_container" /app/server admin partner-key list
      ;;
    create)
      local group=${2:-} scopes=${3:-$default_scopes}
      [[ -n $group ]] || {
        echo "Usage: $0 keys create <group> [scopes]" >&2
        echo "Valid scopes: $default_scopes" >&2
        exit 2
      }
      docker exec "$core_container" /app/server admin partner-key create --group "$group" --scopes "$scopes"
      ;;
    rotate)
      local id=${2:-}
      [[ -n $id ]] || { echo "Usage: $0 keys rotate <id>" >&2; exit 2; }
      docker exec "$core_container" /app/server admin partner-key rotate --id "$id"
      ;;
    revoke)
      local id=${2:-}
      [[ -n $id ]] || { echo "Usage: $0 keys revoke <id>" >&2; exit 2; }
      docker exec "$core_container" /app/server admin partner-key revoke --id "$id"
      ;;
    *)
      echo "Usage: $0 keys {list|create <group> [scopes]|rotate <id>|revoke <id>}" >&2
      echo "Valid scopes: $default_scopes" >&2
      exit 2
      ;;
  esac
}

cmd_logs() {
  local target=${1:-core} lines=${2:-60}
  if [[ $target == "gateway" ]]; then
    docker logs --tail "$lines" "$gateway_container"
  else
    docker logs --tail "$lines" "$core_container"
  fi
}

cmd_smoke() {
  cd "$repo_root"
  python3 scripts/smoke-test.py --base "$public_api"
}

cmd_wipe_users() {
  local force=${1:-}
  local db="$data_dir/ambatumove.sqlite"
  [[ -f $db ]] || { echo "Database not found: $db" >&2; exit 1; }
  if [[ $force != "--yes" ]]; then
    read -rp "Type WIPE to delete all user accounts & activity data (keeps exercises, gyms & partner API keys): " confirm
    [[ $confirm == "WIPE" ]] || { echo "Aborted."; exit 1; }
  fi
  echo "Creating safety backup before wipe..."
  cmd_backup
  python3 - "$db" <<'PY'
import sqlite3, sys
db_path = sys.argv[1]
tables = [
    "weekly_plan_sessions", "weekly_plans",
    "coach_rate_windows", "favorite_gyms",
    "gym_review_moderation_audit", "gym_reviews",
    "workout_revisions", "workout_log_corrections",
    "user_equipment_preset_items", "user_equipment_presets",
    "idempotency_records", "gym_submissions",
    "workout_logs", "workout_programs", "workout_sessions",
    "fitness_profiles", "auth_sessions", "users",
]
conn = sqlite3.connect(db_path, timeout=15)
conn.execute("PRAGMA foreign_keys = OFF;")
existing = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
deleted_users = 0
with conn:
    for t in tables:
        if t in existing:
            cur = conn.execute(f"DELETE FROM {t}")
            if t == "users":
                deleted_users = cur.rowcount
conn.close()
print(f"Wiped user data ({deleted_users} user accounts removed). Exercises, gyms, and partner API keys preserved.")
PY
}

cmd_seed_demo() {
  cd "$repo_root"
  python3 scripts/seed-demo.py --base "http://127.0.0.1:$gateway_port" "$@"
}

interactive_menu() {
  while true; do
    echo ""
    echo "=== AmbatuMove STB Control ==="
    echo "1) Status & resource usage"
    echo "2) Live demo health & endpoint checks"
    echo "3) Deploy release"
    echo "4) Rollback to previous release"
    echo "5) Seed exercises.json & gyms.json"
    echo "6) Create & verify SQLite backup"
    echo "7) List partner API keys"
    echo "8) Create partner API key"
    echo "9) View core-service logs"
    echo "10) Seed demo-ready user account"
    echo "11) Wipe all user accounts & activity data"
    echo "0) Exit"
    read -rp "Choose [0-11]: " choice
    case "$choice" in
      1) cmd_status ;;
      2) cmd_demo ;;
      3) read -rp "Version (e.g. v0.1.15): " v; cmd_deploy "$v" ;;
      4) cmd_rollback ;;
      5) cmd_seed ;;
      6) cmd_backup ;;
      7) cmd_keys list ;;
      8)
        read -rp "Partner group name: " g
        echo "Available scopes: $default_scopes"
        read -rp "Scopes (Enter for all 4): " sc
        cmd_keys create "$g" "${sc:-$default_scopes}"
        ;;
      9) cmd_logs core 60 ;;
      10) cmd_seed_demo ;;
      11) cmd_wipe_users ;;
      0) exit 0 ;;
      *) echo "Invalid option." ;;
    esac
  done
}

cmd=${1:-}
case "$cmd" in
  "") interactive_menu ;;
  help|-h|--help) show_help ;;
  status) cmd_status ;;
  demo) cmd_demo ;;
  deploy) shift; cmd_deploy "$@" ;;
  rollback) shift; cmd_rollback "$@" ;;
  seed) cmd_seed ;;
  seed-demo) shift; cmd_seed_demo "$@" ;;
  wipe-users) shift; cmd_wipe_users "$@" ;;
  backup) cmd_backup ;;
  keys) shift; cmd_keys "$@" ;;
  logs) shift; cmd_logs "$@" ;;
  smoke) cmd_smoke ;;
  *) echo "Unknown command: $cmd" >&2; show_help; exit 2 ;;
esac
