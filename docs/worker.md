# Worker

[English](worker.en.md) · [Índice](../README.md#documentos)

Proceso en Python que recibe los eventos de RabbitMQ, mantiene las métricas y calcula los reportes. No expone ningún puerto y no puede leer las tablas de la API.

## Eventos

| Evento             | Cuándo                   | Qué hace el worker            |
| ------------------ | ------------------------ | ----------------------------- |
| `task.created`     | Se crea una tarea        | Guarda sus fechas             |
| `task.completed`   | Se completa              | Guarda la fecha de cierre     |
| `task.reopened`    | Se reabre una completada | Quita la fecha de cierre      |
| `task.deleted`     | Se elimina               | La excluye de las métricas    |
| `report.requested` | Se pide un reporte       | Calcula y guarda el resultado |

El formato está en [`events.v1.schema.json`](../contracts/events.v1.schema.json). La API y el worker prueban su código con los mismos ejemplos, así que ninguno puede cambiarlo por su cuenta. Los eventos no incluyen el título ni la descripción.

## Métricas

- **Pendientes:** tareas no completadas, incluidas las que están en progreso.
- **Completadas:** tareas con fecha de cierre.
- **Tiempo promedio de resolución:** promedio entre la creación y la última vez que se completó, en segundos. Es `null` si no hay ninguna completada.

Las tareas eliminadas no cuentan. El cálculo es una sola consulta en [`store.py`](../apps/worker/src/taskflow_worker/store.py).

## Duplicados y desorden

RabbitMQ puede entregar un mensaje dos veces o fuera de orden. Cada evento lleva el estado completo y la versión de la tarea, y el worker solo guarda si la versión es mayor que la que tiene. Un reporte terminado tampoco se recalcula.

## Reintentos

```mermaid
flowchart LR
  E{{taskflow.events}} --> Q[worker.events]
  Q --> W[Worker]
  W -->|falla| T[worker.events.retry<br/>espera 10 s]
  T --> Q
  W -->|"no válido, o 5 fallas"| D[worker.events.dlq]
  D -.->|reproceso manual| Q
```

- **Funciona:** se confirma el mensaje.
- **No cumple el formato:** va directo a la cola de fallidos, porque nunca va a funcionar.
- **Falla al procesar:** se reintenta cada 10 segundos, con 5 intentos en total. Después va a la cola de fallidos; si era un reporte, queda como `failed`.
- **El worker se cae mientras procesa:** el mensaje vuelve a la cola. A la quinta vez cuenta como un intento, para que un mensaje que siempre lo tumba también termine en la cola de fallidos.
- **La base no responde:** el worker espera sin gastar intentos, porque todos los mensajes fallarían igual.

## Reprocesar mensajes fallidos

Corrige la causa y luego:

```bash
docker compose exec worker python -m taskflow_worker.replay --dry-run    # solo los muestra
docker compose exec worker python -m taskflow_worker.replay --limit 50   # los devuelve a la cola
```

## Código

| Archivo                               | Contenido                                |
| ------------------------------------- | ---------------------------------------- |
| `consumer.py`                         | Recibe, confirma, reintenta y descarta   |
| `events.py`                           | Modelos y validación de los eventos      |
| `handlers.py`                         | Una función por tipo de evento           |
| `store.py`                            | Consultas SQL                            |
| `broker.py`                           | Conexión, colas y publicación confirmada |
| `replay.py`                           | Reproceso de fallidos                    |
| `config.py`, `log.py`, `telemetry.py` | Configuración, logs JSON y métricas      |

Al detenerse, el worker termina el mensaje actual; los demás vuelven a la cola. Se pueden ejecutar varios a la vez: `docker compose up -d --scale worker=3`.
