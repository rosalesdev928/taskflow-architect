# Worker

[Español](worker.md) · [Index](../README.en.md#documents)

A Python process that receives the events from RabbitMQ, keeps the metrics and computes the reports. It exposes no port and cannot read the tables of the API.

## Events

| Event              | When                        | What the worker does           |
| ------------------ | --------------------------- | ------------------------------ |
| `task.created`     | A task is created           | Stores its dates               |
| `task.completed`   | It is completed             | Stores the completion date     |
| `task.reopened`    | A completed one is reopened | Removes the completion date    |
| `task.deleted`     | It is deleted               | Leaves it out of the metrics   |
| `report.requested` | A report is requested       | Computes and stores the result |

The format is in [`events.v1.schema.json`](../contracts/events.v1.schema.json). The API and the worker test their code against the same examples, so neither can change it alone. Events do not include the title or the description.

## Metrics

- **Pending:** tasks that are not completed, including those in progress.
- **Completed:** tasks with a completion date.
- **Average resolution time:** average between the creation and the last time it was completed, in seconds. It is `null` if none is completed.

Deleted tasks do not count. The computation is a single query in [`store.py`](../apps/worker/src/taskflow_worker/store.py).

## Duplicates and disorder

RabbitMQ can deliver a message twice or out of order. Each event carries the full state and the version of the task, and the worker only saves if that version is higher than the one it has. A finished report is not computed again either.

## Retries

```mermaid
flowchart LR
  E{{taskflow.events}} --> Q[worker.events]
  Q --> W[Worker]
  W -->|fails| T[worker.events.retry<br/>waits 10 s]
  T --> Q
  W -->|"invalid, or 5 failures"| D[worker.events.dlq]
  D -.->|manual replay| Q
```

- **It works:** the message is confirmed.
- **It breaks the format:** it goes straight to the dead letter queue, because it will never work.
- **It fails while handling:** it is retried every 10 seconds, with 5 attempts in total. Then it goes to the dead letter queue; if it was a report, it ends as `failed`.
- **The worker dies while handling:** the message goes back to the queue. The fifth time counts as one attempt, so a message that always kills it also ends in the dead letter queue.
- **The database does not answer:** the worker waits without using up attempts, because every message would fail the same way.

## Replaying failed messages

Fix the cause and then:

```bash
docker compose exec worker python -m taskflow_worker.replay --dry-run    # only shows them
docker compose exec worker python -m taskflow_worker.replay --limit 50   # returns them to the queue
```

## Code

| File                                  | Contents                                    |
| ------------------------------------- | ------------------------------------------- |
| `consumer.py`                         | Receives, confirms, retries and discards    |
| `events.py`                           | Models and validation of the events         |
| `handlers.py`                         | One function per event type                 |
| `store.py`                            | SQL queries                                 |
| `broker.py`                           | Connection, queues and confirmed publishing |
| `replay.py`                           | Replay of failed messages                   |
| `config.py`, `log.py`, `telemetry.py` | Settings, JSON logs and metrics             |

When it stops, the worker finishes the current message; the others go back to the queue. Several can run at once: `docker compose up -d --scale worker=3`.
