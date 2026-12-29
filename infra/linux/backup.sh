#!/usr/bin/env bash
# Dumps the database, checks that the copy can be read and deletes the old ones.
# Restore: docker compose exec -T postgres sh -c \
#   'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <file
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077

backup_dir=${BACKUP_DIR:?set BACKUP_DIR}
keep_days=${BACKUP_KEEP_DAYS:-14}
target="$backup_dir/taskflow-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$target.partial"' EXIT

docker compose exec -T postgres \
  sh -c 'pg_dump --format=custom -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$target.partial"
docker compose exec -T postgres pg_restore --list <"$target.partial" >/dev/null
mv "$target.partial" "$target"
find "$backup_dir" -name 'taskflow-*.dump' -mtime "+$keep_days" -delete
echo "Backup ready: $target ($(du -h "$target" | cut -f1))"
