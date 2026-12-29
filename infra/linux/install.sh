#!/usr/bin/env bash
# Installs TaskFlow as a systemd service on Ubuntu or Debian. Safe to run again to update.
#
#   sudo infra/linux/install.sh              install and start
#   sudo infra/linux/install.sh --no-start   install without touching systemd
set -euo pipefail

APP_USER=taskflow
APP_DIR=/opt/taskflow
BACKUP_DIR=/var/backups/taskflow
UNITS=(taskflow.service taskflow-backup.service taskflow-backup.timer)

start=true
case ${1:-} in
  '') ;;
  --no-start) start=false ;;
  *) echo "Usage: $0 [--no-start]" >&2; exit 2 ;;
esac

[ "$(id -u)" -eq 0 ] || { echo "Run it with sudo" >&2; exit 1; }
for command in docker openssl tar; do
  command -v "$command" >/dev/null || { echo "Missing command: $command" >&2; exit 1; }
done
docker compose version >/dev/null || { echo "Missing the Docker Compose plugin" >&2; exit 1; }

source_dir=$(cd "$(dirname "$0")/../.." && pwd)

echo "== Service user"
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --no-create-home --shell /usr/sbin/nologin "$APP_USER"
fi
# Access to Docker is equivalent to root, so nobody can log in as this user.
usermod --append --groups docker "$APP_USER"

echo "== Files"
install -d -o root -g "$APP_USER" -m 0750 "$APP_DIR"
install -d -o "$APP_USER" -g "$APP_USER" -m 0700 "$BACKUP_DIR"
if [ "$source_dir" != "$APP_DIR" ]; then
  # Files that a newer version no longer has must go. The settings of this server stay.
  find "$APP_DIR" -mindepth 1 -maxdepth 1 ! -name .env ! -name compose.override.yaml -exec rm -rf {} +
  tar -C "$source_dir" --exclude=.git --exclude=node_modules --exclude=dist --exclude=.venv \
    --exclude='.env' -cf - . | tar -C "$APP_DIR" --no-same-owner -xf -
fi
# The service can read the code but not change it. Files stay readable by others because
# containers read them with their own users; the directory above already keeps people out.
chown -R root:"$APP_USER" "$APP_DIR"
chmod -R u=rwX,g=rX,o=rX "$APP_DIR"
chmod 0750 "$APP_DIR"

echo "== Secrets"
"$APP_DIR/infra/scripts/init-env.sh"
chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
chmod 0600 "$APP_DIR/.env"

echo "== systemd"
for unit in "${UNITS[@]}"; do
  install -o root -g root -m 0644 "$APP_DIR/infra/linux/$unit" "/etc/systemd/system/$unit"
done
if $start; then
  # Here and not at every boot, which must work without internet.
  docker compose --project-directory "$APP_DIR" build
  systemctl daemon-reload
  systemctl enable --now taskflow-backup.timer
  systemctl enable taskflow.service
  systemctl restart taskflow.service
  systemctl --no-pager status taskflow.service
fi
echo "Done. Logs: journalctl -u taskflow; docker compose --project-directory $APP_DIR logs"
