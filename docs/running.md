# Ejecutar el proyecto

[English](running.en.md) · [Índice](../README.md#documentos)

## Requisitos

- Docker con Compose. Es lo único necesario para usar la aplicación.
- Para desarrollar: Node.js 22 o superior, [uv](https://docs.astral.sh/uv/), `bash` y `openssl`. En Windows, usa WSL.

## Levantar todo

```bash
docker compose up --build
```

La primera vez tarda más, porque construye las imágenes. Con `--wait -d` al final, el comando termina cuando todos los servicios están sanos y los deja en segundo plano.

Antes que los demás arranca `secrets`, que genera las contraseñas y las guarda en un volumen. Cada servicio solo puede leer las suyas. Para ver una:

```bash
docker compose run --rm --entrypoint cat secrets /secrets/values/RABBITMQ_PASSWORD
```

Para elegirlas tú, crea `.env` antes del primer arranque: `infra/scripts/init-env.sh` lo genera a partir de `.env.example`. Lo que diga `.env` tiene prioridad.

| Dirección                        | Qué es                                | Acceso                                      |
| -------------------------------- | ------------------------------------- | ------------------------------------------- |
| <http://localhost:8088>          | Aplicación                            | Crea una cuenta desde la pantalla de inicio |
| <http://localhost:8088/api/docs> | Documentación interactiva de la API   | Público                                     |
| <http://localhost:15672>         | Panel de RabbitMQ                     | `taskflow` y `RABBITMQ_PASSWORD`            |
| <http://localhost:3030>          | Grafana, si activas la observabilidad | `admin` y `GRAFANA_PASSWORD`                |

Con Compose, todos los puertos se publican solo en `127.0.0.1`: nadie más en la red puede entrar.

## Con métricas y trazas

```bash
docker compose -f compose.yaml -f compose.observability.yaml up --build --wait -d
```

Agrega Prometheus, Tempo y Grafana. Detalles en [Observabilidad](observability.md).

Los demás comandos también deben incluir los dos archivos; si no, apagan la telemetría o dejan Grafana encendido. Para no repetirlos, agrega esta línea a `.env` (puede ser la única):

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

Las bases de datos y la cola siguen en Docker; la API, el relay, el worker y el frontend corren en tu máquina y leen las contraseñas de `.env`. Créalo antes del primer arranque; si ya hay una base con contraseñas generadas, bórrala con `docker compose down -v`.

```bash
npm ci
infra/scripts/init-env.sh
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

| Variable                                                           | Valor inicial                      | Uso                                                            |
| ------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------- |
| `WEB_PORT`                                                         | `8088`                             | Puerto de la aplicación                                        |
| `POSTGRES_PORT`, `REDIS_PORT`, `RABBITMQ_PORT`, `RABBITMQ_UI_PORT` | `55432`, `56379`, `55672`, `15672` | Puertos locales de los servicios de datos                      |
| `GRAFANA_PORT`                                                     | `3030`                             | Puerto de Grafana                                              |
| `JWT_SECRET`                                                       | aleatorio                          | Firma de los tokens de acceso                                  |
| `COOKIE_SECURE`                                                    | `false`                            | Debe ser `true` con HTTPS. `false` solo se acepta en localhost |
| `PUBLIC_ORIGIN`                                                    | `http://localhost:8088`            | Dirección pública, detrás de un proxy con TLS                  |
| `WEB_LISTENER`                                                     | `8080`                             | `8081` si hay un proxy con TLS delante                         |
| `RATE_LIMIT_AUTH`, `RATE_LIMIT_DEFAULT`, `RATE_LIMIT_REPORT`       | `10`, `300`, `10`                  | Solicitudes por minuto                                         |
| `LOG_LEVEL`                                                        | `info`                             | Detalle de los logs                                            |

Las demás variables están en [`.env.example`](../.env.example).

## Problemas comunes

| Síntoma                                       | Solución                                                                                                                                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `port is already allocated`                   | Otro programa usa el puerto. Cambia el valor en `.env` y vuelve a levantar.                                                                                                                                            |
| Quieres una segunda copia en la misma máquina | En su `.env`, define `COMPOSE_PROJECT_NAME` y otros puertos. Las dos copias comparten el nombre de las imágenes: usa `--build` al volver a la otra.                                                                    |
| `password authentication failed`              | `.env` se creó o cambió después del primer arranque, pero la base conserva las contraseñas anteriores. Recupera el `.env` original (o quítalo, si no había) o, si los datos no importan, usa `docker compose down -v`. |
| La sesión no se conserva al recargar          | `COOKIE_SECURE=true` necesita HTTPS. En local usa `false`.                                                                                                                                                             |
| «Demasiados intentos» al entrar               | Es el límite de 10 por minuto. Espera un minuto.                                                                                                                                                                       |
| El reporte no termina                         | Mira `docker compose logs relay worker`.                                                                                                                                                                               |
