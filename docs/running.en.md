# Running the project

[Español](running.md) · [Index](../README.en.md#documents)

## Requirements

- Docker with Compose. Nothing else is needed to use the application.
- `bash` and `openssl` to create the passwords. On Windows, use WSL.
- For development: Node.js 22 or later and [uv](https://docs.astral.sh/uv/).

## Start everything

```bash
infra/scripts/init-env.sh
docker compose up --build --wait -d
```

The first command creates `.env` from `.env.example`, with a random value for each password. If `.env` already exists, it is left alone. The second one ends when every service is healthy; the first time takes longer, because it builds the images.

| Address                          | What it is                            | Access                                              |
| -------------------------------- | ------------------------------------- | --------------------------------------------------- |
| <http://localhost:8088>          | Application                           | Create an account on the first screen               |
| <http://localhost:8088/api/docs> | Interactive API documentation         | Public                                              |
| <http://localhost:15672>         | RabbitMQ management                   | `RABBITMQ_USER` and `RABBITMQ_PASSWORD` from `.env` |
| <http://localhost:3030>          | Grafana, if you turn on observability | `admin` and `GRAFANA_PASSWORD` from `.env`          |

With Compose, every port is published on `127.0.0.1` only: nobody else on the network can get in.

## With metrics and traces

```bash
docker compose -f compose.yaml -f compose.observability.yaml up --build --wait -d
```

It adds Prometheus, Tempo and Grafana. Details in [Observability](observability.en.md).

The other commands must include both files too; otherwise they turn telemetry off or leave Grafana running. To avoid repeating them, add this line to `.env`:

```ini
COMPOSE_FILE=compose.yaml:compose.observability.yaml
```

## Useful commands

```bash
docker compose ps                    # state of each service
docker compose logs -f api worker    # live logs
docker compose up --build -d web     # rebuild a single service
docker compose down                  # stop; the data is kept
docker compose down -v               # stop and DELETE the data
```

## Development without containers

The databases and the queue stay in Docker; the API, the relay, the worker and the frontend run on your machine.

```bash
npm ci
docker compose up --wait -d postgres rabbitmq redis
npm run migrate -w @taskflow/api

# Each one in its own terminal
npm run dev -w @taskflow/api
npm run relay -w @taskflow/api
(cd apps/worker && uv run --env-file ../../.env python -m taskflow_worker)
npm run dev -w @taskflow/web
```

The application is at <http://localhost:5173> and updates when you save. The API, the relay and the worker are restarted by hand. In this mode, the API also accepts connections from your local network on port 3001.

## Settings

Everything is set with environment variables. There are no passwords in the code, and the API does not start if `JWT_SECRET` has fewer than 32 characters or the example value.

| Variable                                                           | Initial value                   | Use                                                              |
| ------------------------------------------------------------------ | ------------------------------- | ---------------------------------------------------------------- |
| `WEB_PORT`                                                         | `8088`                          | Port of the application                                          |
| `POSTGRES_PORT`, `REDIS_PORT`, `RABBITMQ_PORT`, `RABBITMQ_UI_PORT` | `5432`, `6379`, `5672`, `15672` | Local ports of the data services                                 |
| `GRAFANA_PORT`                                                     | `3030`                          | Port of Grafana                                                  |
| `JWT_SECRET`                                                       | random                          | Signs the access tokens                                          |
| `COOKIE_SECURE`                                                    | `false` in `.env.example`       | Must be `true` with HTTPS. `false` is only accepted on localhost |
| `PUBLIC_ORIGIN`                                                    | `http://localhost:8088`         | Public address, behind a TLS proxy                               |
| `WEB_LISTENER`                                                     | `8080`                          | `8081` if there is a TLS proxy in front                          |
| `RATE_LIMIT_AUTH`, `RATE_LIMIT_DEFAULT`, `RATE_LIMIT_REPORT`       | `10`, `300`, `10`               | Requests per minute                                              |
| `LOG_LEVEL`                                                        | `info`                          | Detail of the logs                                               |

The other variables are in [`.env.example`](../.env.example).

## Common problems

| Symptom                                    | Solution                                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run infra/scripts/init-env.sh first`      | `.env` is missing. Run that script.                                                                                                                                 |
| `port is already allocated`                | Another program uses the port. Change the value in `.env` and start again.                                                                                          |
| You want a second copy on the same machine | In its `.env`, set `COMPOSE_PROJECT_NAME` and other ports. Both copies share the image names: use `--build` when going back to the other one.                       |
| `password authentication failed`           | `.env` was created again, but the database keeps the previous passwords. Recover the original `.env` or, if the data does not matter, use `docker compose down -v`. |
| The session is lost on reload              | `COOKIE_SECURE=true` needs HTTPS. Use `false` locally.                                                                                                              |
| "Too many attempts" when signing in        | It is the limit of 10 per minute. Wait one minute.                                                                                                                  |
| The report never ends                      | Look at `docker compose logs relay worker`.                                                                                                                         |
