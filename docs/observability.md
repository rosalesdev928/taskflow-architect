# Observabilidad

[English](observability.en.md) · [Índice](../README.md#documentos)

```bash
docker compose -f compose.yaml -f compose.observability.yaml up --build --wait -d
```

Abre <http://localhost:3030>, entra con `admin` y la contraseña, y busca el panel **TaskFlow**. La contraseña es `GRAFANA_PASSWORD` de `.env`; si no usas ese archivo, se generó sola y la muestra este comando:

```bash
docker compose run --rm --entrypoint cat secrets /secrets/values/GRAFANA_PASSWORD
```

La observabilidad es opcional: sin `compose.observability.yaml`, la aplicación funciona igual.

```mermaid
flowchart LR
  A[API] & R[Relay] & W[Worker] -->|métricas| P[Prometheus]
  A & R & W -->|trazas| T[Tempo]
  Q[RabbitMQ] -->|métricas| P
  P & T --> G[Grafana]
```

Los servicios usan OpenTelemetry, así que cambiar Prometheus o Tempo por otro producto es cuestión de configuración.

## Panel

| Gráfico                                                  | Responde a                 |
| -------------------------------------------------------- | -------------------------- |
| Requests per second, Requests by status                  | ¿Cuánto se usa?            |
| Failed requests (5xx)                                    | ¿Está fallando?            |
| Slowest 5% by route                                      | ¿Qué ruta es lenta?        |
| Oldest event in the outbox, Events waiting in the outbox | ¿El relay publica?         |
| Messages waiting                                         | ¿El worker va al día?      |
| Dead letters                                             | ¿Hay mensajes que revisar? |
| Events processed by outcome, Slowest 5% of events        | ¿Cómo trabaja el worker?   |

## Seguir una solicitud

Cada respuesta de la API trae `X-Request-Id`, y los errores lo incluyen como `requestId`. Ese valor aparece en los logs de Nginx, la API y el worker:

```bash
docker compose logs | grep <requestId>
```

En Grafana, **Explore → Tempo** permite buscarlo con `{ span.request.id = "<requestId>" }`; puede tardar un minuto en aparecer. La traza muestra la solicitud, sus consultas, la publicación del relay y el trabajo del worker, aunque ocurran en momentos distintos.

## Logs

La API, el relay y el worker escriben una línea JSON por suceso. Docker guarda hasta 30 MB por contenedor. `LOG_LEVEL` cambia el detalle.

## Alertas

| Alerta               | Se activa cuando                                                |
| -------------------- | --------------------------------------------------------------- |
| `DeadLetters`        | Hay mensajes fallidos                                           |
| `EventsNotPublished` | Un evento lleva más de un minuto esperando, durante otro minuto |
| `RelaySilent`        | El relay no informa durante 3 minutos                           |
| `WorkerBehind`       | Hay más de 1000 mensajes en espera durante 5 minutos            |
| `ApiErrors`          | Más del 2 % de las solicitudes falla                            |
| `ApiSlow`            | El p95 supera 0.5 segundos durante 5 minutos                    |

Se ven en Grafana, en **Alerting**. Enviarlas por correo o chat requiere agregar Alertmanager. Las reglas están en [`alerts.yml`](../infra/observability/alerts.yml).

## Estado de los servicios

Docker comprueba la API con `/health/ready`, y el relay y el worker con un archivo que actualizan mientras trabajan. `docker compose ps` muestra el resultado.
