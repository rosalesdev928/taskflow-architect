# Base de datos

[English](database.en.md) · [Índice](../README.md#documentos)

PostgreSQL 18, con un esquema por servicio: `app` es de la API y `analytics` del worker.

```mermaid
erDiagram
  users ||--o{ refresh_sessions : tiene
  users ||--o{ projects : crea
  users ||--o{ tasks : crea
  projects |o--o{ tasks : agrupa
  tasks ||--o{ task_activity : registra
  users ||--o{ report_requests : pide
  report_requests ||..o| reports : "resultado (sin clave foránea)"
  tasks ||..o| task_facts : "copia por eventos (sin clave foránea)"

  users {
    uuid id PK
    text email "único sin distinguir mayúsculas"
    text password_hash "Argon2id"
    timestamptz created_at
  }
  refresh_sessions {
    uuid id PK
    uuid user_id FK
    uuid family_id "un inicio de sesión"
    text token_hash "nunca el token"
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
    text_array labels "máximo 5"
    jsonb checklist "máximo 30 pasos"
    numeric position "orden manual"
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
    timestamptz published_at "vacío si está pendiente"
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

`outbox`, `task_facts` y `reports` no tienen claves foráneas a propósito: son la frontera entre los servicios.

## Reglas que cuida la base

- `completed_at` existe solo si la tarea está completada (`CHECK`).
- Una tarea no puede apuntar al proyecto de otro usuario: la clave foránea incluye `user_id`.
- Al eliminar un proyecto, sus tareas quedan sin proyecto. Al eliminar un usuario, se borran sus datos de `app`.
- Una clave de idempotencia no se repite para el mismo usuario.
- El límite de 30 pasos se valida en la API; el de 5 etiquetas, también en la base.

## Índices

| Índice                           | Consulta que atiende                                                 |
| -------------------------------- | -------------------------------------------------------------------- |
| `tasks_user_position_idx`        | Todas las tareas de un usuario, en orden                             |
| `tasks_user_status_position_idx` | Una columna del tablero                                              |
| `tasks_project_position_idx`     | Una columna dentro de un proyecto. Parcial: solo tareas con proyecto |
| `task_activity_task_idx`         | Historial de una tarea                                               |
| `outbox_pending_idx`             | Eventos por publicar. Parcial, así que sigue pequeño                 |
| `outbox_published_idx`           | Limpieza de eventos ya publicados                                    |
| `task_facts_user_idx`            | Reporte: incluye las fechas para calcular sin leer la tabla          |
| `users_email_key`                | Inicio de sesión, con `lower(email)`                                 |

La prueba de carga falla si alguna tabla de la API, salvo el outbox, se lee completa. Los resultados están en [Rendimiento](performance.md).

## Usuarios y permisos

| Usuario             | Puede                                              | No puede                                   |
| ------------------- | -------------------------------------------------- | ------------------------------------------ |
| `taskflow_migrator` | Crear y cambiar tablas                             | —                                          |
| `taskflow_api`      | Leer y escribir en `app`; leer `analytics.reports` | Crear tablas, leer el resto de `analytics` |
| `taskflow_worker`   | Leer y escribir en `analytics`                     | Leer nada de `app`                         |

[`init-roles.sh`](../infra/postgres/init-roles.sh) los crea y [`check-infra.sh`](../infra/scripts/check-infra.sh) comprueba estos permisos con el sistema en marcha.

## Migraciones

Están en [`migrations.ts`](../apps/api/src/shared/infrastructure/migrations.ts) y se aplican solas antes de que arranque la API.

| Migración                     | Cambio                                           |
| ----------------------------- | ------------------------------------------------ |
| `001_users_sessions_tasks`    | Usuarios, sesiones y tareas                      |
| `002_idempotency_fingerprint` | Detecta una clave reutilizada con otro contenido |
| `003_outbox_and_reports`      | Outbox, solicitudes y resultados de reportes     |
| `004_task_facts`              | Datos para las métricas                          |
| `005_outbox_traceparent`      | Une las trazas a través de la cola               |
| `006_reports_user_index`      | Índice para limpiar reportes antiguos            |
| `007_task_planning`           | Prioridad, fecha límite y etiquetas              |
| `008_projects`                | Proyectos y pasos                                |
| `009_task_order`              | Orden manual                                     |
| `010_task_activity`           | Historial                                        |

No hay migraciones de vuelta atrás: un error se corrige con una migración nueva.

## Cuánto se guardan los datos

- Eventos publicados: 7 días.
- Reportes: 30 días; se limpian cuando el usuario pide otro.
- Sesiones vencidas: hasta el siguiente inicio de sesión del usuario.

## Consultar la base

```bash
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
SELECT status, count(*) FROM app.tasks GROUP BY status;
SELECT count(*) FROM app.outbox WHERE published_at IS NULL;  -- eventos por publicar
```
