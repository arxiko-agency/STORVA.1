#!/usr/bin/env bash
# Backs up the production database and uploaded images into ./backups/.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
compose=(docker compose -f docker-compose.prod.yml)

# The password goes through a temporary config file, not the process list.
"${compose[@]}" exec -T mongodb sh -c '
  cfg=$(mktemp); trap "rm -f $cfg" EXIT
  printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD" > "$cfg"
  mongodump --config="$cfg" --username="$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase=admin \
    --db="$MONGO_INITDB_DATABASE" --archive --gzip
' > "backups/db-$stamp.archive.gz.partial"
mv "backups/db-$stamp.archive.gz.partial" "backups/db-$stamp.archive.gz"

"${compose[@]}" exec -T backend tar -C /app/uploads -czf - . > "backups/uploads-$stamp.tar.gz.partial"
mv "backups/uploads-$stamp.tar.gz.partial" "backups/uploads-$stamp.tar.gz"
echo "Backup written: backups/db-$stamp.archive.gz and backups/uploads-$stamp.tar.gz"
