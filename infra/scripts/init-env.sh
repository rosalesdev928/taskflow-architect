#!/usr/bin/env bash
# Creates .env from .env.example with a random value for every secret.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
[ ! -e .env ] || { echo ".env already exists; nothing changed"; exit 0; }

temporary=$(mktemp .env.XXXXXX)
trap 'rm -f "$temporary"' EXIT
while IFS= read -r line; do
  case $line in
    *=change-me*) printf '%s=%s\n' "${line%%=*}" "$(openssl rand -hex 32)" ;;
    *) printf '%s\n' "$line" ;;
  esac
done <.env.example >"$temporary"
mv "$temporary" .env
echo "Created .env with random secrets"
