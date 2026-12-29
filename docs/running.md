# Ejecutar el proyecto

[English](running.en.md) · [Índice](../README.md#documentos)

## Requisitos

- Docker con Compose. Es lo único necesario para usar la aplicación.
- `bash` y `openssl` para crear las contraseñas. En Windows, usa WSL.
- Para desarrollar: Node.js 22 o superior y [uv](https://docs.astral.sh/uv/).

## Levantar todo

```bash
infra/scripts/init-env.sh
docker compose up --build --wait -d
```

El primer comando crea `.env` a partir de `.env.example`, con un valor aleatorio para cada contraseña. Si `.env` ya existe, no lo toca. El segundo termina cuando todos los servicios están sanos; la primera vez tarda más, porque construye las imágenes.

| Dirección                        | Qué es                                | Acceso                                          |
| -------------------------------- | ------------------------------------- | ----------------------------------------------- |
| <http://localhost:8088>          | Aplicación                            | Crea una cuenta desde la pantalla de inicio     |
| <http://localhost:8088/api/docs> | Documentación interactiva de la API   | Público                                         |
| <http://localhost:15672>         | Panel de RabbitMQ                     | `RABBITMQ_USER` y `RABBITMQ_PASSWORD` de `.env` |
| <http://localhost:3030>          | Grafana, si activas la observabilidad | `admin` y `GRAFANA_PASSWORD` de `.env`          |

Con Compose, todos los puertos se publican solo en `127.0.0.1`: nadie más en la red puede entrar.

## Con métricas y trazas

```bash
docker compose -f compose.yaml -f compose.observability.yaml up --build --wait -d
```

Agrega Prometheus, Tempo y Grafana. Detalles en [Observabilidad](observability.md).

Los demás comandos también deben incluir los dos archivos; si no, apagan la telemetría o dejan Grafana encendido. Para no repetirlos, agrega esta línea a `.env`:

```ini
COMPOSE_FILE=compose.yaml:compose.observability.yaml
```

## Comandos útiles

```bash
docker compose ps                    # estado de cada servicio
docker compose logs -f api worker    # logs en vivo
docker compose up --build -d web     # reconstruir un solo servicio
docker compose down                  # detener; los datos se conservan
docker compose down -v               # detener y BORRAR los datos
```

## Desarrollo sin contenedores

Las bases de datos y la cola siguen en Docker; la API, el relay, el worker y el frontend corren en tu máquina.

```bash
npm ci
docker compose up --wait -d postgres rabbitmq redis
npm run migrate -w @taskflow/api

# Cada uno en su terminal
npm run dev -w @taskflow/api
npm run relay -w @taskflow/api
(cd apps/worker && uv run --env-file ../../.env python -m taskflow_worker)
npm run dev -w @taskflow/web
```

La aplicación queda en <http://localhost:5173> y se actualiza al guardar. La API, el relay y el worker se reinician a mano. En este modo, la API también acepta conexiones de tu red local por el puerto 3001.

## Configuración

Todo se configura con variables de entorno. No hay contraseñas en el código, y la API no arranca si `JWT_SECRET` tiene menos de 32 caracteres o el valor de ejemplo.

| Variable                                                           | Valor inicial                   | Uso                                                            |
| ------------------------------------------------------------------ | ------------------------------- | -------------------------------------------------------------- |
| `WEB_PORT`                                                         | `8088`                          | Puerto de la aplicación                                        |
| `POSTGRES_PORT`, `REDIS_PORT`, `RABBITMQ_PORT`, `RABBITMQ_UI_PORT` | `5432`, `6379`, `5672`, `15672` | Puertos locales de los servicios de datos                      |
| `GRAFANA_PORT`                                                     | `3030`                          | Puerto de Grafana                                              |
| `JWT_SECRET`                                                       | aleatorio                       | Firma de los tokens de acceso                                  |
| `COOKIE_SECURE`                                                    | `false` en `.env.example`       | Debe ser `true` con HTTPS. `false` solo se acepta en localhost |
| `PUBLIC_ORIGIN`                                                    | `http://localhost:8088`         | Dirección pública, detrás de un proxy con TLS                  |
| `WEB_LISTENER`                                                     | `8080`                          | `8081` si hay un proxy con TLS delante                         |
| `RATE_LIMIT_AUTH`, `RATE_LIMIT_DEFAULT`, `RATE_LIMIT_REPORT`       | `10`, `300`, `10`               | Solicitudes por minuto                                         |
| `LOG_LEVEL`                                                        | `info`                          | Detalle de los logs                                            |

Las demás variables están en [`.env.example`](../.env.example).

## Problemas comunes

| Síntoma                                       | Solución                                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run infra/scripts/init-env.sh first`         | Falta `.env`. Ejecuta ese script.                                                                                                                                 |
| `port is already allocated`                   | Otro programa usa el puerto. Cambia el valor en `.env` y vuelve a levantar.                                                                                       |
| Quieres una segunda copia en la misma máquina | En su `.env`, define `COMPOSE_PROJECT_NAME` y otros puertos. Las dos copias comparten el nombre de las imágenes: usa `--build` al volver a la otra.               |
| `password authentication failed`              | `.env` se creó de nuevo, pero la base conserva las contraseñas anteriores. Recupera el `.env` original o, si los datos no importan, usa `docker compose down -v`. |
| La sesión no se conserva al recargar          | `COOKIE_SECURE=true` necesita HTTPS. En local usa `false`.                                                                                                        |
| «Demasiados intentos» al entrar               | Es el límite de 10 por minuto. Espera un minuto.                                                                                                                  |
| El reporte no termina                         | Mira `docker compose logs relay worker`.                                                                                                                          |
