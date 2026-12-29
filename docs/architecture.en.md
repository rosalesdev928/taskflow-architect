# Architecture

[Español](architecture.md) · [Index](../README.en.md#documents)

## Services

| Service    | Technology                        | Responsibility                                                    |
| ---------- | --------------------------------- | ----------------------------------------------------------------- |
| `web`      | Nginx and React                   | Serves the frontend and forwards `/api`. It is the only entrance. |
| `api`      | TypeScript, NestJS 12 on Fastify  | Users, sessions, tasks, projects and report requests.             |
| `relay`    | TypeScript, same image as the API | Takes the events from the database to RabbitMQ.                   |
| `worker`   | Python 3.14                       | Keeps the metrics and computes the reports.                       |
| `migrate`  | Same image as the API             | Updates the tables and exits, before the rest starts.             |
| `postgres` | PostgreSQL 18                     | Schema `app` for the API and `analytics` for the worker.          |
| `rabbitmq` | RabbitMQ 4                        | Event queue, retries and failed messages.                         |
| `redis`    | Redis 8                           | Counters of the rate limits. It holds no business data.           |

The `web` container is in a network where it only reaches the API, not the databases or the queue.

## Layers of the API

Each module separates what decides from what connects, and has only the layers it needs: `tasks` and `projects` have all four; `auth` and `reports` have no `domain`; `outbox` has no `http` either, because nobody calls it from outside.

```mermaid
flowchart LR
  H[http<br/>controllers and validation] --> A[application<br/>use cases and ports]
  A --> D[domain<br/>pure rules]
  I[infrastructure<br/>SQL, JWT, RabbitMQ] -.->|implements the ports| A
```

- **domain:** rules as pure functions. For example, `changeTaskStatus` in [`task.ts`](../apps/api/src/tasks/domain/task.ts).
- **application:** one use case per action. It declares what it needs as interfaces, such as [`TaskRepository`](../apps/api/src/tasks/application/ports.ts).
- **infrastructure:** implements those interfaces with Kysely, Argon2 or RabbitMQ.
- **http:** validates the input and shapes the response.

The `*.module.ts` files are the only place where the pieces are joined. A lint rule forbids importing the framework from the domain and the use cases, and the use cases from the domain, so CI guards the separation.

## Patterns

**Ports and adapters.** The domain imports neither NestJS nor SQL. Replacing RabbitMQ with another queue touches no business rule: in the relay, [`amqp-event-publisher.ts`](../apps/api/src/outbox/infrastructure/amqp-event-publisher.ts) and its settings are replaced; in the worker, the files that receive and publish messages.

**Repository.** Use cases ask for tasks without knowing where they come from, so they are tested with an in-memory version.

**Unit of Work.** [`UnitOfWork`](../apps/api/src/shared/application/unit-of-work.ts) opens a transaction and hands out repositories that share it. The task, its history and its event are saved together.

**Transactional Outbox.** Publishing to the queue after saving can fail and lose the event. Here the event is written to the `app.outbox` table inside the same transaction, and the relay publishes it afterwards.

**Strategy.** [`handlers.py`](../apps/worker/src/taskflow_worker/handlers.py) maps each event type to its function.

## SOLID

| Principle             | Where to see it                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------- |
| Single responsibility | One class per use case: `CreateTask`, `PlaceTask`, `DeleteTask`.                              |
| Open/closed           | A new event in the worker is added to `HANDLERS`; the consumer does not change.               |
| Liskov substitution   | The real repository and the one used in tests fulfil the same contract.                       |
| Interface segregation | `Login` only receives users, passwords, sessions and tokens. There is no catch-all interface. |
| Dependency inversion  | Use cases depend on their own interfaces; the infrastructure implements them.                 |

## Decisions

| Decision                                   | Reason                                                                                   | Rejected alternative                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Asynchronous report (`202`)                | The API answers at once, even if the computation is slow or the worker is down.          | Calling the worker over REST: both would have to be available at the same time. |
| RabbitMQ with quorum queues                | It confirms every message and offers retries and a dead letter queue without extra code. | Kafka: made for volumes and replays that are not needed here.                   |
| Relay as its own process                   | If the queue fails, the API does not notice. Each one scales separately.                 | Publishing from the API after saving: it can lose events.                       |
| One database, two schemas                  | Each service has its user and its tables, with a single database to maintain.            | Two databases: more cost without a benefit at this scale.                       |
| Events with the full state and its version | Duplicates and disorder are harmless: the highest version wins.                          | Events with only the change: they would demand strict order.                    |
| A version on each task                     | Two people cannot overwrite each other without knowing.                                  | Locking the task while someone edits it.                                        |
| Kysely                                     | Visible SQL, with types checked at compile time.                                         | A full ORM: it hides the queries that matter here.                              |
| NestJS on Fastify                          | Dependency injection and OpenAPI already solved.                                         | Fastify alone: that structure would have to be built.                           |

## Known limits

- **Reports are eventual.** They may miss changes from the last few seconds; the screen says so.
- **Events can arrive more than once.** Delivery is at least once, and the worker ignores the repeated ones.
- **Deleting does not check the version.** It deletes the task even if someone edited it just before.
- **The manual order has a limit.** After about 500 insertions in a row into the same gap, the pagination of that spot stops accepting the position.
