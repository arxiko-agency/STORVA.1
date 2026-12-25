#!/usr/bin/env bash
# Usage: scripts/restore.sh backups/db-<stamp>.archive.gz [backups/uploads-<stamp>.tar.gz]
# DESTRUCTIVE: replaces the collections contained in the archive.
set -euo pipefail
db_file="$(realpath "${1:?database archive is required}")"
uploads_file="${2:+$(realpath "$2")}"
cd "$(dirname "$0")/.."
compose=(docker compose -f docker-compose.prod.yml)
gzip -t "$db_file"
[ -z "$uploads_file" ] || gzip -t "$uploads_file"

read -r -p "This overwrites PRODUCTION data. Type 'restore' to continue: " answer
[ "$answer" = "restore" ] || { echo "Cancelled"; exit 1; }

"${compose[@]}" stop frontend backend
"${compose[@]}" exec -T mongodb sh -c '
  cfg=$(mktemp); trap "rm -f $cfg" EXIT
  printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD" > "$cfg"
  mongorestore --config="$cfg" --username="$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase=admin \
    --archive --gzip --drop --nsInclude="$MONGO_INITDB_DATABASE.*"
' < "$db_file"

if [ -n "$uploads_file" ]; then
  "${compose[@]}" run --rm --no-deps -T backend tar -C /app/uploads -xzf - < "$uploads_file"
fi
"${compose[@]}" up -d
echo "Restore finished. Check: docker compose -f docker-compose.prod.yml ps"
