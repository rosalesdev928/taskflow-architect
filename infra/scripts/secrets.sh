#!/bin/sh
# Runs in Compose before everything else and leaves each service a file with only its own
# passwords. A value in .env wins; the rest are random, created once and kept in the volume.
set -eu
umask 077
cd /secrets
mkdir -p values

secret() { # name: prints its value
  value=$(printenv "$1" || true)
  # The API refuses the example value, so a plain copy of .env.example works too.
  case $1=$value in JWT_SECRET=change-me*) value= ;; esac
  if [ -z "$value" ]; then
    [ -s "values/$1" ] || od -An -N32 -tx1 /dev/urandom | tr -d ' \n' >"values/$1"
    value=$(cat "values/$1")
  fi
  printf '%s' "$value" >"values/$1"
  printf '%s' "$value"
}

quoted() { # value: safe to load with the shell
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"
}

give() { # file, owner, names...
  file=$1 owner=$2
  shift 2
  for name in "$@"; do
    value=$(secret "$name")
    printf '%s=%s\n' "$name" "$(quoted "$value")"
  done >"$file.new"
  chmod 0400 "$file.new"
  chown "$owner" "$file.new"
  mv -f "$file.new" "$file"
}

# The owner is the user of each container, so no service can read the file of another.
give postgres.env 0 POSTGRES_PASSWORD DB_MIGRATOR_PASSWORD DB_API_PASSWORD DB_WORKER_PASSWORD
give rabbitmq.env 0 RABBITMQ_PASSWORD
give redis.env 0 REDIS_PASSWORD
give api.env 1000 DB_API_PASSWORD REDIS_PASSWORD JWT_SECRET
give relay.env 1001 DB_API_PASSWORD RABBITMQ_PASSWORD
give migrate.env 1002 DB_MIGRATOR_PASSWORD
give worker.env 10001 DB_WORKER_PASSWORD RABBITMQ_PASSWORD
give grafana.env 472 GRAFANA_PASSWORD
chmod 0755 .
