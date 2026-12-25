#!/usr/bin/env bash
# Runs backup.sh, then deletes backups older than KEEP_DAYS (default 14). Meant for cron.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
exec 9> backups/.lock
if command -v flock >/dev/null; then flock -n 9 || { echo "A backup is already running"; exit 1; }; fi
echo "$(date -u +%FT%TZ) backup started"
bash scripts/backup.sh
# Only reached after a successful backup, so failures never remove the old copies.
find backups -maxdepth 1 -type f \( -name 'db-*.archive.gz' -o -name 'uploads-*.tar.gz' \) \
  -mtime +"${KEEP_DAYS:-14}" -delete
echo "$(date -u +%FT%TZ) backup finished"
