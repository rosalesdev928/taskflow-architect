#!/usr/bin/env bash
# Loads the API with k6 on a throwaway database, then reports slow statements and index usage.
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
export POSTGRES_HOST=localhost REDIS_HOST=localhost
export POSTGRES_PORT=55432 REDIS_PORT=56379 API_PORT=53001
# One machine plays every user, so the limits would only measure themselves.
export RATE_LIMIT_AUTH=1000000 RATE_LIMIT_DEFAULT=1000000 RATE_LIMIT_ACCOUNT=1000000
export LOG_LEVEL=warn COOKIE_SECURE=false WEB_ORIGINS=http://localhost:5173
export BASE_URL="http://localhost:$API_PORT"

compose() { docker compose -p taskflow-load -f compose.yaml -f infra/load/compose.yaml "$@"; }
database() {
  compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q "$@"
}
api_pid=
cleanup() {
  [ -z "$api_pid" ] || kill "$api_pid" 2>/dev/null || true
  compose down --volumes >/dev/null 2>&1 || true
}
trap cleanup EXIT

npm run build -w @taskflow/api
compose up --wait postgres redis
node apps/api/dist/migrate.js
password_hash=$(cd apps/api && node -e \
  'require("@node-rs/argon2").hash(process.env.LOAD_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 }).then(console.log)')
echo "seeding ${TASKS:=1000000} tasks"
database -v tasks="$TASKS" -v password_hash="$password_hash" -o /dev/null <infra/load/seed.sql

node apps/api/dist/main.js &
api_pid=$!
curl --silent --fail --output /dev/null --retry 20 --retry-delay 1 --retry-connrefused \
  "$BASE_URL/api/v1/health/ready"
kill -0 "$api_pid" # Another process answering on the port is not our API.

status=0
k6 run --quiet infra/load/api.js || status=$?
database <infra/load/report.sql || status=1
[ "$status" -eq 0 ]
