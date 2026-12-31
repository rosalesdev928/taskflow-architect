# Observability

[Español](observability.md) · [Index](../README.en.md#documents)

```bash
docker compose -f compose.yaml -f compose.observability.yaml up --build --wait -d
```

Open <http://localhost:3030>, sign in with `admin` and the password, and look for the **TaskFlow** dashboard. The password is `GRAFANA_PASSWORD` in `.env`; without that file it was generated, and this command shows it:

```bash
docker compose run --rm --entrypoint cat secrets /secrets/values/GRAFANA_PASSWORD
```

Observability is optional: without `compose.observability.yaml`, the application works the same.

```mermaid
flowchart LR
  A[API] & R[Relay] & W[Worker] -->|metrics| P[Prometheus]
  A & R & W -->|traces| T[Tempo]
  Q[RabbitMQ] -->|metrics| P
  P & T --> G[Grafana]
```

The services use OpenTelemetry, so replacing Prometheus or Tempo with another product is a matter of settings.

## Dashboard

| Chart                                                    | It answers                     |
| -------------------------------------------------------- | ------------------------------ |
| Requests per second, Requests by status                  | How much is it used?           |
| Failed requests (5xx)                                    | Is it failing?                 |
| Slowest 5% by route                                      | Which route is slow?           |
| Oldest event in the outbox, Events waiting in the outbox | Is the relay publishing?       |
| Messages waiting                                         | Is the worker keeping up?      |
| Dead letters                                             | Are there messages to look at? |
| Events processed by outcome, Slowest 5% of events        | How is the worker doing?       |

## Following a request

Every response of the API carries `X-Request-Id`, and errors include it as `requestId`. That value appears in the logs of Nginx, the API and the worker:

```bash
docker compose logs | grep <requestId>
```

In Grafana, **Explore → Tempo** finds it with `{ span.request.id = "<requestId>" }`; it can take a minute to appear. The trace shows the request, its queries, the publishing by the relay and the work of the worker, even if they happen at different times.

## Logs

The API, the relay and the worker write one JSON line per event. Docker keeps up to 30 MB per container. `LOG_LEVEL` changes the detail.

## Alerts

| Alert                | It fires when                                              |
| -------------------- | ---------------------------------------------------------- |
| `DeadLetters`        | There are failed messages                                  |
| `EventsNotPublished` | An event has waited for over a minute, for one more minute |
| `RelaySilent`        | The relay does not report for 3 minutes                    |
| `WorkerBehind`       | Over 1000 messages wait for 5 minutes                      |
| `ApiErrors`          | Over 2% of the requests fail                               |
| `ApiSlow`            | The p95 stays over 0.5 seconds for 5 minutes               |

They show in Grafana, under **Alerting**. Sending them by email or chat requires adding Alertmanager. The rules are in [`alerts.yml`](../infra/observability/alerts.yml).

## Service health

Docker checks the API with `/health/ready`, and the relay and the worker with a file that they update while they work. `docker compose ps` shows the result.
