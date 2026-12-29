# Cómo funciona

[English](how-it-works.en.md) · [Índice](../README.md#documentos)

## Iniciar sesión

```mermaid
sequenceDiagram
  participant N as Navegador
  participant A as API
  participant P as PostgreSQL
  N->>A: POST /auth/login
  A->>P: busca al usuario
  A->>A: comprueba la contraseña (Argon2id)
  A->>P: guarda la sesión (solo el hash del token)
  A-->>N: token de acceso (15 min) + cookie de renovación (7 días)
  Note over N,A: Cuando el token vence
  N->>A: POST /auth/refresh (con la cookie)
  A->>P: marca el token como usado y crea otro
  A-->>N: token nuevo + cookie nueva
```

- El token de acceso vive solo en la memoria de la página. El de renovación está en una cookie que JavaScript no puede leer.
- Cada token de renovación sirve una vez. Si alguien reutiliza uno viejo, se cierra toda esa sesión, porque puede ser robado.
- Hay 10 segundos de tolerancia para dos pestañas que renuevan a la vez.
- La sesión dura 7 días desde el inicio; renovarla no la alarga.

## Crear o completar una tarea

```mermaid
sequenceDiagram
  participant N as Navegador
  participant A as API
  participant P as PostgreSQL
  participant R as Relay
  participant Q as RabbitMQ
  participant W as Worker
  N->>A: POST /tasks
  rect rgba(120,140,200,0.15)
    A->>P: tarea + historial + evento (una transacción)
  end
  A-->>N: 201
  R->>P: lee eventos pendientes, cada 500 ms
  R->>Q: publica y espera confirmación
  R->>P: los marca como publicados
  Q->>W: task.created
  W->>P: actualiza analytics.task_facts
```

- Solo generan eventos las acciones que cambian las métricas: crear, completar, reabrir y eliminar. Editar el título o pasar a «En progreso» no.
- El navegador envía una clave (`Idempotency-Key`) al crear. Si la red falla y reintenta, no aparece una tarea repetida.

## Editar entre dos personas

Cada tarea tiene una `version` que sube con cada cambio, y quien edita envía la que leyó. Si no coincide, la API responde `409` y no guarda nada. El frontend avisa y conserva lo escrito; al guardar de nuevo envía solo los campos que cambiaste, así no deshace lo que hizo el otro.

## Mover en el tablero

El navegador muestra el cambio al instante y envía el estado y la tarea que queda encima (`afterId`). La API calcula una posición decimal intermedia, así que mover una tarea actualiza una sola fila. Si la API lo rechaza, la tarjeta vuelve a su lugar.

## Generar un reporte

1. `POST /reports` guarda la solicitud y su evento, y responde `202` con estado `pending`.
2. El relay publica el evento y el worker lo recibe.
3. El worker cuenta las tareas pendientes y completadas, y promedia el tiempo entre crear y completar.
4. El navegador pregunta cada 2 segundos hasta que el estado es `completed` o `failed`. Si pasa un minuto, deja de preguntar y ofrece un botón para volver a consultar.

En la prueba de carga, el 95 % de los reportes tardó menos de 0.62 segundos en total. En el reporte, «pendientes» incluye también las tareas en progreso.

## Cuando algo falla

| Falla                    | Qué ve el usuario                                  | Qué hace el sistema                                                                           |
| ------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| RabbitMQ caído           | Las tareas funcionan; el reporte espera            | Los eventos quedan en el outbox. El relay reintenta cada vez más espaciado, hasta 10 segundos |
| Worker caído             | Igual que el anterior                              | Los mensajes esperan en la cola                                                               |
| Redis caído              | Nada                                               | Cada proceso de la API cuenta los límites en su memoria                                       |
| PostgreSQL caído         | Un mensaje de error con opción de reintentar       | La API se marca como no disponible; el worker espera sin gastar reintentos                    |
| API caída                | Un mensaje de error; la sesión se conserva         | Nginx responde un error con el mismo formato que la API                                       |
| Mensaje con error        | El reporte aparece como fallido y puede pedir otro | 5 intentos, y luego a la cola de fallidos. Ver [Worker](worker.md)                            |
| Proceso detenido a mitad | Nada                                               | Lo no confirmado vuelve a la cola o al outbox                                                 |
