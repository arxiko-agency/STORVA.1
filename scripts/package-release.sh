#!/usr/bin/env bash
# Builds a shareable ZIP without secrets, certificates, backups or build output.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../storva-release.zip}"
rm -f "$out"
find . \( -name node_modules -o -name dist -o -name .angular -o -name .git -o -name backups \
          -o -name certs -o -path ./backend/uploads \) -prune \
  -o -type f \( -name '.env.example' -o ! \( -name '.env*' -o -name '*.pem' -o -name '*.key' \
          -o -name '*.p12' -o -name '*.zip' -o -name '*.log' -o -name '*.archive.gz' \) \) -print \
  | zip -q "$out" -@
echo "Created $out"
