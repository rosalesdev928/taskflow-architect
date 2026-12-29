#!/usr/bin/env bash
# Checks the running Compose stack: service logins and database isolation between roles.
set -euo pipefail
cd "$(dirname "$0")/../.."

failures=0
report() { # name, expected status (0 = succeeds, 1 = fails), actual status
  if { [ "$2" -eq 0 ] && [ "$3" -eq 0 ]; } || { [ "$2" -ne 0 ] && [ "$3" -ne 0 ]; }; then
    echo "ok    $1"
  else
    echo "FAIL  $1"
    failures=$((failures + 1))
  fi
}

sql() { # role, password variable, statement
  docker compose exec -T postgres sh -c \
    '. /secrets/postgres.env; eval "PGPASSWORD=\$$2"; export PGPASSWORD; psql -h 127.0.0.1 -v ON_ERROR_STOP=1 -qtA -U "$1" -d "$POSTGRES_DB" -c "$3"' \
    sh "$1" "$2" "$3" >/dev/null 2>&1
}
expect_sql() { # name, expected status, role, password variable, statement
  local status=0
  sql "$3" "$4" "$5" || status=$?
  report "$1" "$2" "$status"
}

cleanup() {
  sql taskflow_migrator DB_MIGRATOR_PASSWORD \
    'DROP TABLE IF EXISTS app.infra_probe, analytics.infra_probe' || true
}
trap cleanup EXIT

expect_sql "migrator creates tables" 0 taskflow_migrator DB_MIGRATOR_PASSWORD \
  'CREATE TABLE app.infra_probe (id int); CREATE TABLE analytics.infra_probe (id int)'
expect_sql "api writes to app" 0 taskflow_api DB_API_PASSWORD 'INSERT INTO app.infra_probe VALUES (1)'
expect_sql "worker writes to analytics" 0 taskflow_worker DB_WORKER_PASSWORD \
  'INSERT INTO analytics.infra_probe VALUES (1)'
expect_sql "worker cannot read app" 1 taskflow_worker DB_WORKER_PASSWORD 'SELECT * FROM app.infra_probe'
expect_sql "api cannot read analytics by default" 1 taskflow_api DB_API_PASSWORD \
  'SELECT * FROM analytics.infra_probe'
expect_sql "api cannot create tables" 1 taskflow_api DB_API_PASSWORD 'CREATE TABLE app.nope (id int)'

status=0
docker compose exec -T rabbitmq sh -c \
  '. /secrets/rabbitmq.env; rabbitmqctl -q authenticate_user "$RABBITMQ_DEFAULT_USER" "$RABBITMQ_PASSWORD"' >/dev/null 2>&1 || status=$?
report "rabbitmq accepts the configured user" 0 "$status"

status=0
docker compose exec -T redis sh -c 'redis-cli ping | grep -q PONG' >/dev/null 2>&1 || status=$?
report "redis rejects anonymous clients" 1 "$status"

for service in api relay worker; do
  status=0
  docker compose exec -T "$service" sh -c 'cat /secrets/postgres.env /secrets/values/JWT_SECRET' >/dev/null 2>&1 || status=$?
  report "$service cannot read the passwords of others" 1 "$status"
done

# Otherwise anyone could escape the limits by changing a header.
status=0
if [ -n "$(docker compose ps -q web)" ]; then
  docker compose exec -T web wget -qO /dev/null --header 'X-Forwarded-For: 203.0.113.77' \
    http://127.0.0.1:8080/ || status=$?
  sleep 1
  logs=$(docker compose logs --since 1m web)
  [[ $logs != *203.0.113.77* ]] || status=1
  report "nginx ignores the address that a client claims" 0 "$status"
fi

[ "$failures" -eq 0 ] || { echo "$failures check(s) failed"; exit 1; }
