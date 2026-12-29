#!/usr/bin/env bash
# Loads the API, the relay and the worker with k6 on a throwaway database, then reports slow
# statements and index usage, and checks that every event was handled.
# Settings: RATE (iterations per second), DURATION, TASKS (seeded rows). Needs k6 and Docker.
set -euo pipefail
cd "$(dirname "$0")/../.."
command -v k6 >/dev/null || { echo "k6 is not installed: https://grafana.com/docs/k6" >&2; exit 1; }

# Its own project, ports and passwords: it never touches the development data.
secret() { openssl rand -hex 24; }
POSTGRES_PASSWORD=$(secret) DB_MIGRATOR_PASSWORD=$(secret) DB_API_PASSWORD=$(secret)
DB_WORKER_PASSWORD=$(secret) RABBITMQ_PASSWORD=$(secret) REDIS_PASSWORD=$(secret)
JWT_SECRET=$(secret) LOAD_PASSWORD=$(secret)
export POSTGRES_PASSWORD DB_MIGRATOR_PASSWORD DB_API_PASSWORD DB_WORKER_PASSWORD
export RABBITMQ_PASSWORD REDIS_PASSWORD JWT_SECRET LOAD_PASSWORD
export POSTGRES_DB=taskflow POSTGRES_USER=postgres RABBITMQ_USER=taskflow
export POSTGRES_PORT=55432 REDIS_PORT=56379 RABBITMQ_PORT=55672 RABBITMQ_UI_PORT=55673 API_PORT=53001
# One machine plays every user, so the limits would only measure themselves.
export RATE_LIMIT_AUTH=1000000 RATE_LIMIT_DEFAULT=1000000 RATE_LIMIT_REPORT=1000000
export LOG_LEVEL=warn COOKIE_SECURE=false PUBLIC_ORIGIN=http://localhost:5173
export BASE_URL="http://localhost:$API_PORT"

compose() { docker compose -p taskflow-load -f compose.yaml -f infra/load/compose.yaml "$@"; }
database() {
  compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q "$@"
}
trap 'compose down --volumes >/dev/null 2>&1 || true' EXIT

compose up --build --wait api rabbitmq
password_hash=$(compose exec -T -e LOAD_PASSWORD api node -e \
  'require("@node-rs/argon2").hash(process.env.LOAD_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 }).then(console.log)')
echo "seeding ${TASKS:=1000000} tasks"
database -v tasks="$TASKS" -v password_hash="$password_hash" -o /dev/null <infra/load/seed.sql

compose up --wait relay worker

status=0
k6 run --quiet infra/load/api.js || status=$?

# Everything published and handled shortly after the load stops, and nothing given up.
queued() {
  compose exec -T rabbitmq rabbitmqctl -q --no-table-headers list_queues name messages |
    awk -v queue="$1" '$1 == queue { print $2 }'
}
waiting() {
  echo $(($(database -tA -c 'SELECT count(*) FROM app.outbox WHERE published_at IS NULL') + $(queued worker.events)))
}
for _ in $(seq 15); do
  left=$(waiting)
  [ "$left" -gt 0 ] || break
  sleep 1
done
echo "== Events: $(database -tA -c 'SELECT count(*) FROM app.outbox') created, $left waiting, $(queued worker.events.dlq) dead"
[ "$left" -eq 0 ] && [ "$(queued worker.events.dlq)" -eq 0 ] || status=1

database <infra/load/report.sql || status=1
exit "$status"
