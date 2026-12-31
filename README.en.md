# TaskFlow Architect

[Español](README.md)

A task manager built with three services: a **TypeScript API** (NestJS), a **Python worker** that computes metrics and a **React frontend**. They talk over REST and a RabbitMQ queue.

![TaskFlow board](docs/images/board.png)

_The interface is available in Spanish and English._

## Run it

You only need Docker with Compose.

```bash
docker compose up --build
```

The passwords are generated on the first start; there are none in the code. Open <http://localhost:8088> and create an account. You can try the API at <http://localhost:8088/api/docs>.

To add metrics, traces and dashboards, or if something does not start, see [Running the project](docs/running.en.md).

To stop it: `docker compose down`. The data is kept.

## Two-minute tour

1. Create an account, add a few tasks and drag them to **Completed**.
2. Open **Overview** and generate the report: the Python worker computes it from the events it received through the queue.
3. Stop the worker with `docker compose stop worker` and ask for another report. The application keeps working and the report waits.
4. Start it with `docker compose start worker`: the report completes by itself.

## Architecture

```mermaid
flowchart LR
  U[Browser] --> N[Nginx<br/>frontend and proxy]
  N -->|/api| A[API<br/>NestJS]
  A --> C[(Redis<br/>rate limits)]
  A -->|"task + event,<br/>one transaction"| P[(PostgreSQL<br/>app)]
  R[Relay] -->|reads the outbox| P
  R -->|publishes| Q[[RabbitMQ]]
  Q --> W[Worker<br/>Python]
  W --> M[(PostgreSQL<br/>analytics)]
  A -->|reads reports| M
```

Saving a task and telling the worker about it happen in a single transaction. If RabbitMQ goes down, the API keeps working and the events wait without being lost.

## Decisions and patterns

| Pattern              | What it is for                                                         |
| -------------------- | ---------------------------------------------------------------------- |
| Ports and adapters   | The business rules know nothing about NestJS, SQL or RabbitMQ.         |
| Repository           | Use cases are tested without a database.                               |
| Unit of Work         | The task, its history and its event are saved together, or nothing is. |
| Transactional Outbox | No event is lost between the database and the queue.                   |
| Strategy             | The worker picks the handler by event type, without chains of `if`.    |

The reasons, the rejected alternatives and how SOLID applies are in [Architecture](docs/architecture.en.md).

## Tests

```bash
npm ci
npm test
```

They cover the contracts, the API and the frontend. They need Node.js 22 or later and Docker, because the API is tested with real PostgreSQL, Redis and RabbitMQ. There are also worker, black-box, browser, infrastructure and load tests: see [Testing](docs/testing.en.md).

## Documents

| Document                                  | Contents                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| [Running the project](docs/running.en.md) | Requirements, ports, settings, local development and common problems         |
| [Architecture](docs/architecture.en.md)   | Services, layers, patterns, SOLID and decisions                              |
| [How it works](docs/how-it-works.en.md)   | Complete flows: session, tasks, report and what happens when something fails |
| [Database](docs/database.en.md)           | Tables, relations, indexes, permissions and migrations                       |
| [API](docs/api.en.md)                     | Endpoints, errors, pagination, versions and examples                         |
| [Worker](docs/worker.en.md)               | Events, metrics, retries and failed messages                                 |
| [Frontend](docs/frontend.en.md)           | Screens, session, data, languages and accessibility                          |
| [Security](docs/security.en.md)           | Controls, permissions and accepted risks                                     |
| [Testing](docs/testing.en.md)             | What each suite checks, how to run it and CI                                 |
| [Performance](docs/performance.en.md)     | Results measured with one million tasks                                      |
| [Observability](docs/observability.en.md) | Logs, metrics, traces and alerts                                             |
| [Linux](docs/linux.en.md)                 | Server installation, users, permissions, Nginx and backups                   |
| [AWS](docs/aws.en.md)                     | Diagram and Terraform; not deployed                                          |
| [Phases](docs/phases.en.md)               | How it was built, step by step                                               |

## Structure

```text
apps/api         API and relay (TypeScript)
apps/worker      Worker (Python)
apps/web         Frontend (React)
contracts        Event format, shared by the API and the worker
infra            Docker, Nginx, Linux, AWS, observability and load test
tests            Black-box and browser tests
docs             Documentation
```

## With one more week

1. **Password recovery and email verification.** They do not exist yet, because they need a mail service.
2. **Continuous deployment.** CI tests everything, but does not publish images or deploy to AWS.
3. **Reports without polling.** The browser asks every 2 seconds; with Server-Sent Events it would get the report as soon as it is ready.
4. **A text index for the search.** It now walks the user's tasks; `pg_trgm` would keep it fast in very large accounts.
5. **Alert delivery.** Alerts show in Grafana but reach nobody; Alertmanager is missing.
6. **Backups outside the server**, with an automatic test restore.
