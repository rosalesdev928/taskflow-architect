#!/usr/bin/env bash
# Replaces all the data with a copy made by backup.sh, or changes nothing if the copy fails.
# A copy from an older version works too: the migrations run again at the end.
set -euo pipefail
[ $# -eq 1 ] || { echo "Usage: $0 <file.dump>" >&2; exit 2; }
exec 3<"$1"
cd "$(dirname "$0")/../.."

trap 'docker compose up --detach --wait' EXIT
docker compose stop api relay worker
docker compose exec -T postgres sh -c '
  set -e
  trap "rm -f /tmp/restore.*" EXIT
  cat >/tmp/restore.dump
  pg_restore -f /tmp/restore.sql /tmp/restore.dump
  export PGOPTIONS="-c client_min_messages=warning"
  psql -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -c "DROP SCHEMA IF EXISTS app, analytics CASCADE" -f /tmp/restore.sql
' <&3
echo "Restored: $1"
