# Database

[Español](database.md) · [Index](../README.en.md#documents)

PostgreSQL 18, with one schema per service: `app` belongs to the API and `analytics` to the worker.

```mermaid
erDiagram
  users ||--o{ refresh_sessions : has
  users ||--o{ projects : creates
  users ||--o{ tasks : creates
  projects |o--o{ tasks : groups
  tasks ||--o{ task_activity : records
  users ||--o{ report_requests : requests
  report_requests ||..o| reports : "result (no foreign key)"
  tasks ||..o| task_facts : "copy built from events (no foreign key)"

  users {
    uuid id PK
    text email "unique, case-insensitive"
    text password_hash "Argon2id"
    timestamptz created_at
  }
  refresh_sessions {
    uuid id PK
    uuid user_id FK
    uuid family_id "one sign-in"
    text token_hash "never the token"
    timestamptz expires_at
    timestamptz used_at
    timestamptz revoked_at
  }
  projects {
    uuid id PK
    uuid user_id FK
    text name
    text color
    timestamptz created_at
  }
  tasks {
    uuid id PK
    uuid user_id FK
    uuid project_id FK
    text title
    text description
    text status "pending, in_progress, completed"
    text priority "low, medium, high"
    date due_date
    text_array labels "5 at most"
    jsonb checklist "30 steps at most"
    numeric position "manual order"
    integer version
    text idempotency_key
    text idempotency_fingerprint
    timestamptz created_at
    timestamptz updated_at
    timestamptz completed_at
  }
  task_activity {
    bigint id PK
    uuid task_id FK
    timestamptz occurred_at
    jsonb details
  }
  report_requests {
    uuid id PK
    uuid user_id FK
    timestamptz requested_at
  }
  outbox {
    bigint id PK
    uuid event_id
    text type
    jsonb payload
    text traceparent
    timestamptz created_at
    timestamptz published_at "empty while pending"
  }
  task_facts {
    uuid task_id PK
    uuid user_id
    integer version
    timestamptz created_at
    timestamptz completed_at
    timestamptz deleted_at
  }
  reports {
    uuid report_id PK
    uuid user_id
    text status "completed, failed"
    integer pending
    integer completed
    double avg_resolution_seconds
    timestamptz generated_at
    text error
  }
```

`outbox`, `task_facts` and `reports` have no foreign keys on purpose: they are the border between the services.

## Rules kept by the database

- `completed_at` exists only if the task is completed (`CHECK`).
- A task cannot point to another user's project: the foreign key includes `user_id`.
- When a project is deleted, its tasks stay without a project. When a user is deleted, their data in `app` goes too.
- An idempotency key cannot repeat for the same user.
- The limit of 30 steps is checked in the API; the one of 5 labels, in the database too.

## Indexes

| Index                            | Query it serves                                                  |
| -------------------------------- | ---------------------------------------------------------------- |
| `tasks_user_position_idx`        | All the tasks of a user, in order                                |
| `tasks_user_status_position_idx` | One column of the board                                          |
| `tasks_project_position_idx`     | One column within a project. Partial: only tasks with a project  |
| `task_activity_task_idx`         | History of a task                                                |
| `outbox_pending_idx`             | Events to publish. Partial, so it stays small                    |
| `outbox_published_idx`           | Cleanup of published events                                      |
| `task_facts_user_idx`            | Report: includes the dates, to compute without reading the table |
| `users_email_key`                | Sign-in, with `lower(email)`                                     |

The load test fails if any table of the API, except the outbox, is read whole. The results are in [Performance](performance.en.md).

## Users and permissions

| User                | Can                                               | Cannot                                      |
| ------------------- | ------------------------------------------------- | ------------------------------------------- |
| `taskflow_migrator` | Create and change tables                          | —                                           |
| `taskflow_api`      | Read and write in `app`; read `analytics.reports` | Create tables, read the rest of `analytics` |
| `taskflow_worker`   | Read and write in `analytics`                     | Read anything in `app`                      |

[`init-roles.sh`](../infra/postgres/init-roles.sh) creates them and [`check-infra.sh`](../infra/scripts/check-infra.sh) checks these permissions on the running system.

## Migrations

They are in [`migrations.ts`](../apps/api/src/shared/infrastructure/migrations.ts) and run by themselves before the API starts.

| Migration                     | Change                                  |
| ----------------------------- | --------------------------------------- |
| `001_users_sessions_tasks`    | Users, sessions and tasks               |
| `002_idempotency_fingerprint` | Detects a key reused with other content |
| `003_outbox_and_reports`      | Outbox, report requests and results     |
| `004_task_facts`              | Data for the metrics                    |
| `005_outbox_traceparent`      | Joins the traces across the queue       |
| `006_reports_user_index`      | Index to clean up old reports           |
| `007_task_planning`           | Priority, due date and labels           |
| `008_projects`                | Projects and steps                      |
| `009_task_order`              | Manual order                            |
| `010_task_activity`           | History                                 |

There are no down migrations: a mistake is fixed with a new migration.

## How long data is kept

- Published events: 7 days.
- Reports: 30 days; they are cleaned up when the user requests another.
- Expired sessions: until the next sign-in of the user.

## Querying the database

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
SELECT status, count(*) FROM app.tasks GROUP BY status;
SELECT count(*) FROM app.outbox WHERE published_at IS NULL;  -- events to publish
```
