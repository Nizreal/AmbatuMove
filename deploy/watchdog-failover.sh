#!/usr/bin/env bash
# Automated STB -> Backup VM failover watchdog for AmbatuMove.
# Checks primary STB every 10s; after 2 consecutive failures (~15-20s),
# starts cloudflared on the backup VM if the local VM backend is healthy.
#
# Usage:
#   watchdog-failover.sh            # single check (for cron)
#   watchdog-failover.sh --daemon   # continuous 10s loop (for systemd or live demo)
#
# Fail back to the primary STB once it is healthy again:
#   sudo systemctl stop cloudflared
set -euo pipefail

PUBLIC_URL="${AMBATUMOVE_PUBLIC_URL:-https://nizdri.stei.fun/ready}"
LOCAL_URL="${AMBATUMOVE_LOCAL_URL:-http://127.0.0.1:18081/ready}"
THRESHOLD="${AMBATUMOVE_FAILOVER_THRESHOLD:-2}"
INTERVAL="${AMBATUMOVE_CHECK_INTERVAL:-10}"
CURL_TIMEOUT="${AMBATUMOVE_CURL_TIMEOUT:-5}"
SERVICE_NAME="${AMBATUMOVE_TUNNEL_SERVICE:-cloudflared}"
STATE_FILE="${AMBATUMOVE_WATCHDOG_STATE:-/run/ambatumove-watchdog.fails}"

log_msg() {
  printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$1"
  logger -t ambatumove-watchdog "$1" || true
}

check_once() {
  # Already failed over; stay active until an operator manually fails back.
  if systemctl is-active --quiet "$SERVICE_NAME"; then
    return 0
  fi

  # Primary STB is healthy.
  if curl -fsS --max-time "$CURL_TIMEOUT" "$PUBLIC_URL" >/dev/null 2>&1; then
    if [[ -f "$STATE_FILE" ]]; then
      rm -f "$STATE_FILE"
      log_msg "Primary STB recovered; failure counter reset."
    fi
    return 0
  fi

  local prev_fails=0 fails
  if [[ -f "$STATE_FILE" ]]; then
    prev_fails=$(cat "$STATE_FILE" 2>/dev/null || echo 0)
    [[ $prev_fails =~ ^[0-9]+$ ]] || prev_fails=0
  fi
  fails=$((prev_fails + 1))
  echo "$fails" > "$STATE_FILE"
  log_msg "Primary STB check failed ($fails/$THRESHOLD)."

  if (( fails >= THRESHOLD )); then
    if curl -fsS --max-time "$CURL_TIMEOUT" "$LOCAL_URL" >/dev/null 2>&1; then
      log_msg "Threshold reached; starting $SERVICE_NAME failover on VM."
      systemctl start "$SERVICE_NAME"
      rm -f "$STATE_FILE"
    else
      log_msg "Primary STB down ($fails/$THRESHOLD), but local VM backend at $LOCAL_URL is not ready; skipping failover."
    fi
  fi
}

if [[ ${1:-} == "--daemon" ]]; then
  log_msg "Watchdog started (interval=${INTERVAL}s, threshold=${THRESHOLD})."
  while true; do
    check_once || true
    sleep "$INTERVAL"
  done
else
  check_once
fi
