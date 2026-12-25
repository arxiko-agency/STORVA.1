#!/usr/bin/env bash
# Usage: scripts/test-restore.sh [backups/db-<stamp>.archive.gz]   (default: newest)
# Safe on production: restores into "<database>_restoretest", compares counts, then drops it.
set -euo pipefail
cd "$(dirname "$0")/.."
file="${1:-$(ls -t backups/db-*.archive.gz 2>/dev/null | head -1)}"
[ -n "$file" ] || { echo "No backup found"; exit 1; }
gzip -t "$file"
compose=(docker compose -f docker-compose.prod.yml)

"${compose[@]}" exec -T mongodb sh -c '
  cfg=$(mktemp); trap "rm -f $cfg" EXIT
  printf "password: \"%s\"\n" "$MONGO_INITDB_ROOT_PASSWORD" > "$cfg"
  mongorestore --config="$cfg" --username="$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase=admin \
    --archive --gzip --drop --nsInclude="$MONGO_INITDB_DATABASE.*" \
    --nsFrom="$MONGO_INITDB_DATABASE.*" --nsTo="${MONGO_INITDB_DATABASE}_restoretest.*"
' < "$file"

"${compose[@]}" exec -T mongodb sh -c 'mongosh --nodb --quiet --eval "
  const c = new Mongo(\"mongodb://127.0.0.1:27017\");
  c.getDB(\"admin\").auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
  const live = c.getDB(process.env.MONGO_INITDB_DATABASE);
  const copy = c.getDB(process.env.MONGO_INITDB_DATABASE + \"_restoretest\");
  let restored = 0, current = 0;
  for (const name of live.getCollectionNames().sort()) {
    const a = copy.getCollection(name).countDocuments(), b = live.getCollection(name).countDocuments();
    restored += a; current += b;
    print(name + \" restored=\" + a + \" live=\" + b);
  }
  copy.dropDatabase();
  if (current > 0 && restored === 0) { print(\"RESTORE TEST FAILED: nothing was restored\"); quit(1); }
  print(\"Restore test finished. Small differences are normal if data changed after the backup.\");
"'
