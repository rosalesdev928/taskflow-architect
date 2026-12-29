# Linux

[English](linux.en.md) · [Índice](../README.md#documentos)

Instala TaskFlow como servicio en Ubuntu o Debian. Hace falta Docker con Compose y `openssl`.

El instalador, los permisos y las unidades se probaron en un contenedor de Ubuntu. Falta probar el arranque completo con systemd en un servidor real.

## Instalar

```bash
sudo infra/linux/install.sh
```

El [script](../infra/linux/install.sh) se puede repetir para actualizar: conserva `.env`, `compose.override.yaml` y los datos, y borra los archivos que la versión nueva ya no tiene. Con `--no-start` copia todo sin tocar systemd. Hace esto:

1. Crea el usuario de sistema `taskflow`, sin contraseña ni consola.
2. Copia el proyecto a `/opt/taskflow`.
3. Genera `.env` si no existe.
4. Construye las imágenes.
5. Instala las unidades de systemd y arranca el servicio, también en cada reinicio. Arrancar no necesita internet.

## Usuarios y permisos

| Ruta                    | Dueño               | Permisos | Motivo                                             |
| ----------------------- | ------------------- | -------- | -------------------------------------------------- |
| `/opt/taskflow`         | `root:taskflow`     | `750`    | El servicio lee el código, pero no puede cambiarlo |
| `/opt/taskflow/.env`    | `taskflow:taskflow` | `600`    | Solo el servicio lee las contraseñas               |
| `/var/backups/taskflow` | `taskflow:taskflow` | `700`    | Las copias contienen todos los datos               |

El usuario `taskflow` pertenece al grupo `docker`, que equivale a ser administrador. Por eso nadie puede iniciar sesión con él, y systemd limita lo que el servicio puede escribir.

## Administrar

```bash
systemctl status taskflow
sudo systemctl restart taskflow
journalctl -u taskflow
sudo docker compose --project-directory /opt/taskflow logs -f api
```

## HTTPS con Nginx

La aplicación escucha solo en `127.0.0.1:8088`. Para publicarla, [`nginx-site.conf`](../infra/linux/nginx-site.conf) pone delante el Nginx del servidor, con TLS y redirección desde HTTP. Los pasos, incluido el certificado y su renovación, están al inicio de ese archivo.

Después, en `/opt/taskflow/.env`:

```ini
COOKIE_SECURE=true
PUBLIC_ORIGIN=https://tu-dominio
WEB_LISTENER=8081
```

Y reinicia el servicio. Sin `WEB_LISTENER=8081`, todos los visitantes compartirían los mismos límites de uso.

## Copias de seguridad

Un temporizador guarda la base cada día a las 03:00, comprueba que la copia se pueda leer y borra las de más de 14 días.

```bash
systemctl list-timers taskflow-backup.timer     # próxima ejecución
sudo systemctl start taskflow-backup.service    # copiar ahora
sudo ls -lh /var/backups/taskflow
```

Para restaurar una copia, que **reemplaza los datos actuales**:

```bash
sudo /opt/taskflow/infra/linux/restore.sh /var/backups/taskflow/taskflow-FECHA.dump
```

El [script](../infra/linux/restore.sh) detiene los servicios, reemplaza los datos y vuelve a arrancar. Si la copia está dañada, no cambia nada. También acepta copias de versiones anteriores.

Las copias quedan en el mismo servidor. Para protegerse de perderlo, hay que copiarlas a otro lugar.
