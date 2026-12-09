#!/usr/bin/env bash
# Automated STB -> Backup VM failover watchdog for AmbatuMove.
#
# Install on the backup VM (with cloudflared initially stopped & disabled):
#   sudo chmod +x /opt/ambatumove-deployment/repo/deploy/watchdog-failover.sh
#   echo '* * * * * root /opt/ambatumove-deployment/repo/deploy/watchdog-failover.sh' | sudo tee /etc/cron.d/ambatumove-watchdog >/dev/null
#   sudo chmod 644 /etc/cron.d/ambatumove-watchdog
#
# Fail back to the primary STB once it is healthy again:
#   sudo systemctl stop cloudflared
set -euo pipefail

PUBLIC_URL="${AMBATUMOVE_PUBLIC_URL:-https://nizdri.stei.fun/ready}"
LOCAL_URL="${AMBATUMOVE_LOCAL_URL:-http://127.0.0.1:18081/ready}"
THRESHOLD="${AMBATUMOVE_FAILOVER_THRESHOLD:-3}"
SERVICE_NAME="${AMBATUMOVE_TUNNEL_SERVICE:-cloudflared}"
STATE_FILE="${AMBATUMOVE_WATCHDOG_STATE:-/run/ambatumove-watchdog.fails}"

# Already failed over; stay active until an operator manually fails back.
if systemctl is-active --quiet "$SERVICE_NAME"; then
  exit 0
fi

# Primary STB is healthy.
if curl -fsS --max-time 8 "$PUBLIC_URL" >/dev/null 2>&1; then
  rm -f "$STATE_FILE"
  exit 0
fi

prev_fails=0
if [[ -f "$STATE_FILE" ]]; then
  prev_fails=$(cat "$STATE_FILE" 2>/dev/null || echo 0)
  [[ $prev_fails =~ ^[0-9]+$ ]] || prev_fails=0
fi
fails=$((prev_fails + 1))
echo "$fails" > "$STATE_FILE"

if (( fails >= THRESHOLD )); then
  if curl -fsS --max-time 5 "$LOCAL_URL" >/dev/null 2>&1; then
    logger -t ambatumove-watchdog "Primary STB failed $fails checks; starting $SERVICE_NAME failover on VM."
    systemctl start "$SERVICE_NAME"
    rm -f "$STATE_FILE"
  else
    logger -t ambatumove-watchdog "Primary STB down ($fails checks), but local VM backend at $LOCAL_URL is not ready; skipping failover."
  fi
fi
