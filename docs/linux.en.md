# Linux

[Español](linux.md) · [Index](../README.en.md#documents)

Installs TaskFlow as a service on Ubuntu or Debian. It needs Docker with Compose and `openssl`.

The installer, the permissions and the units were tested in an Ubuntu container. A full start with systemd on a real server is still to be tested.

## Install

```bash
sudo infra/linux/install.sh
```

The [script](../infra/linux/install.sh) can be repeated to update: it keeps `.env`, `compose.override.yaml` and the data, and deletes the files that the new version no longer has. With `--no-start` it copies everything without touching systemd. It does this:

1. Creates the system user `taskflow`, without a password or a shell.
2. Copies the project to `/opt/taskflow`.
3. Generates `.env` if it does not exist.
4. Builds the images.
5. Installs the systemd units and starts the service, also on every boot. Starting does not need internet.

## Users and permissions

| Path                    | Owner               | Permissions | Reason                                           |
| ----------------------- | ------------------- | ----------- | ------------------------------------------------ |
| `/opt/taskflow`         | `root:taskflow`     | `750`       | The service reads the code, but cannot change it |
| `/opt/taskflow/.env`    | `taskflow:taskflow` | `600`       | Only the service reads the passwords             |
| `/var/backups/taskflow` | `taskflow:taskflow` | `700`       | The backups hold all the data                    |

The `taskflow` user belongs to the `docker` group, which is equivalent to being an administrator. That is why nobody can log in as it, and systemd limits what the service can write.

## Manage

```bash
systemctl status taskflow
sudo systemctl restart taskflow
journalctl -u taskflow
sudo docker compose --project-directory /opt/taskflow logs -f api
```

## HTTPS with Nginx

The application only listens on `127.0.0.1:8088`. To publish it, [`nginx-site.conf`](../infra/linux/nginx-site.conf) puts the server's Nginx in front, with TLS and a redirect from HTTP. The steps, including the certificate and its renewal, are at the top of that file.

Then, in `/opt/taskflow/.env`:

```ini
COOKIE_SECURE=true
PUBLIC_ORIGIN=https://your-domain
WEB_LISTENER=8081
```

And restart the service. Without `WEB_LISTENER=8081`, all the visitors would share the same rate limits.

## Backups

A timer saves the database every day at 03:00, checks that the copy can be read and deletes the ones older than 14 days.

```bash
systemctl list-timers taskflow-backup.timer     # next run
sudo systemctl start taskflow-backup.service    # back up now
sudo ls -lh /var/backups/taskflow
```

To restore a copy, which **replaces the current data**:

```bash
sudo /opt/taskflow/infra/linux/restore.sh /var/backups/taskflow/taskflow-DATE.dump
```

The [script](../infra/linux/restore.sh) stops the services, replaces the data and starts again. If the copy is damaged, it changes nothing. It also accepts copies from earlier versions.

The copies stay on the same server. To be safe from losing it, copy them somewhere else.
