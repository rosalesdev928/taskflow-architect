# How it works

[Español](how-it-works.md) · [Index](../README.en.md#documents)

## Signing in

```mermaid
sequenceDiagram
  participant N as Browser
  participant A as API
  participant P as PostgreSQL
  N->>A: POST /auth/login
  A->>P: finds the user
  A->>A: checks the password (Argon2id)
  A->>P: stores the session (only the hash of the token)
  A-->>N: access token (15 min) + refresh cookie (7 days)
  Note over N,A: When the token expires
  N->>A: POST /auth/refresh (with the cookie)
  A->>P: marks the token as used and creates another
  A-->>N: new token + new cookie
```

- The access token lives only in the memory of the page. The refresh token is in a cookie that JavaScript cannot read.
- Each refresh token works once. If someone reuses an old one, the whole session ends, because it may be stolen.
- There are 10 seconds of tolerance for two tabs that refresh at the same time.
- A session lasts 7 days from sign-in; refreshing does not extend it.

## Creating or completing a task

```mermaid
sequenceDiagram
  participant N as Browser
  participant A as API
  participant P as PostgreSQL
  participant R as Relay
  participant Q as RabbitMQ
  participant W as Worker
  N->>A: POST /tasks
  rect rgba(120,140,200,0.15)
    A->>P: task + history + event (one transaction)
  end
  A-->>N: 201
  R->>P: reads pending events, every 500 ms
  R->>Q: publishes and waits for the confirmation
  R->>P: marks them as published
  Q->>W: task.created
  W->>P: updates analytics.task_facts
```

- Only the actions that change the metrics create events: create, complete, reopen and delete. Editing the title or moving to "In progress" does not.
- The browser sends a key (`Idempotency-Key`) when creating. If the network fails and it tries again, no duplicate appears.

## Two people editing

Each task has a `version` that goes up with every change, and whoever edits sends the one they read. If it does not match, the API answers `409` and saves nothing. The frontend says so and keeps what was typed; saving again sends only the fields you changed, so it does not undo what the other one did.

## Moving on the board

The browser shows the change at once and sends the status and the task that ends right above (`afterId`). The API computes a decimal position in between, so moving a task updates a single row. If the API refuses, the card goes back to its place.

## Generating a report

1. `POST /reports` stores the request and its event, and answers `202` with status `pending`.
2. The relay publishes the event and the worker receives it.
3. The worker counts pending and completed tasks, and averages the time between creating and completing.
4. The browser asks every 2 seconds until the status is `completed` or `failed`. After one minute it stops and offers a button to check again.

In the load test, 95% of the reports took less than 0.62 seconds in total. In the report, "pending" also includes the tasks in progress.

## When something fails

| Failure                  | What the user sees                                      | What the system does                                                                |
| ------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| RabbitMQ down            | Tasks work; the report waits                            | Events stay in the outbox. The relay retries at growing intervals, up to 10 seconds |
| Worker down              | Same as above                                           | Messages wait in the queue                                                          |
| Redis down               | Nothing                                                 | Each API process counts the limits in its memory                                    |
| PostgreSQL down          | An error message with a retry option                    | The API reports itself as not ready; the worker waits without using up retries      |
| API down                 | An error message; the session is kept                   | Nginx answers with an error in the same format as the API                           |
| A message with an error  | The report shows as failed and another can be requested | 5 attempts, then the dead letter queue. See [Worker](worker.en.md)                  |
| A process killed halfway | Nothing                                                 | What was not confirmed goes back to the queue or the outbox                         |
