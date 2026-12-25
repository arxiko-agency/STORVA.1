#!/usr/bin/env bash
# Adds (or replaces) a daily 02:30 server-time backup in the current user's crontab.
# Run once on the server, as a user who can run docker.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
command -v crontab >/dev/null || { echo "cron is not installed"; exit 1; }
mkdir -p "$root/backups"
marker="# storva-daily-backup"
line="30 2 * * * bash '$root/scripts/daily-backup.sh' >> '$root/backups/backup.log' 2>&1 $marker"
{ crontab -l 2>/dev/null | grep -vF "$marker" || true; echo "$line"; } | crontab -
echo "Installed: $line"
