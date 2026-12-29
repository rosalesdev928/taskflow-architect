# Arquitectura

[English](architecture.en.md) · [Índice](../README.md#documentos)

## Servicios

| Servicio   | Tecnología                          | Responsabilidad                                                 |
| ---------- | ----------------------------------- | --------------------------------------------------------------- |
| `web`      | Nginx y React                       | Sirve el frontend y reenvía `/api`. Es la única entrada.        |
| `api`      | TypeScript, NestJS 12 sobre Fastify | Usuarios, sesiones, tareas, proyectos y solicitudes de reporte. |
| `relay`    | TypeScript, misma imagen que la API | Lleva los eventos de la base de datos a RabbitMQ.               |
| `worker`   | Python 3.14                         | Mantiene las métricas y calcula los reportes.                   |
| `migrate`  | Misma imagen que la API             | Actualiza las tablas y termina, antes de que arranque lo demás. |
| `postgres` | PostgreSQL 18                       | Esquema `app` para la API y `analytics` para el worker.         |
| `rabbitmq` | RabbitMQ 4                          | Cola de eventos, reintentos y mensajes fallidos.                |
| `redis`    | Redis 8                             | Contadores de los límites de uso. No guarda datos del negocio.  |

El contenedor `web` está en una red donde solo alcanza a la API, no a las bases de datos ni a la cola.

## Capas de la API

Cada módulo separa lo que decide de lo que conecta, y tiene solo las capas que necesita: `tasks` y `projects` tienen las cuatro; `auth` y `reports` no tienen `domain`; `outbox` tampoco tiene `http`, porque nadie lo llama desde fuera.

```mermaid
flowchart LR
  H[http<br/>controladores y validación] --> A[application<br/>casos de uso y puertos]
  A --> D[domain<br/>reglas puras]
  I[infrastructure<br/>SQL, JWT, RabbitMQ] -.->|implementa los puertos| A
```

- **domain:** reglas en funciones puras. Por ejemplo, `changeTaskStatus` en [`task.ts`](../apps/api/src/tasks/domain/task.ts).
- **application:** un caso de uso por acción. Declara como interfaz lo que necesita, por ejemplo [`TaskRepository`](../apps/api/src/tasks/application/ports.ts).
- **infrastructure:** implementa esas interfaces con Kysely, Argon2 o RabbitMQ.
- **http:** valida la entrada y traduce la respuesta.

Los archivos `*.module.ts` son el único lugar donde se unen las piezas. Una regla de lint impide importar el framework desde el dominio y los casos de uso, y los casos de uso desde el dominio, así que el CI cuida la separación.

## Patrones

**Puertos y adaptadores.** El dominio no importa NestJS ni SQL. Cambiar RabbitMQ por otra cola no toca ninguna regla de negocio: en el relay se reemplaza [`amqp-event-publisher.ts`](../apps/api/src/outbox/infrastructure/amqp-event-publisher.ts) y su configuración; en el worker, los archivos que reciben y publican mensajes.

**Repository.** Los casos de uso piden tareas sin saber de dónde salen, así que se prueban con una versión en memoria.

**Unit of Work.** [`UnitOfWork`](../apps/api/src/shared/application/unit-of-work.ts) abre una transacción y entrega repositorios que la comparten. La tarea, su historial y su evento se guardan juntos.

**Transactional Outbox.** Publicar en la cola después de guardar puede fallar y perder el evento. Aquí el evento se escribe en la tabla `app.outbox` dentro de la misma transacción, y el relay lo publica después.

**Strategy.** [`handlers.py`](../apps/worker/src/taskflow_worker/handlers.py) asocia cada tipo de evento con su función.

## SOLID

| Principio                 | Dónde se ve                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| Responsabilidad única     | Una clase por caso de uso: `CreateTask`, `PlaceTask`, `DeleteTask`.                           |
| Abierto/cerrado           | Un evento nuevo en el worker se agrega a `HANDLERS`; el consumidor no cambia.                 |
| Sustitución de Liskov     | El repositorio real y el de las pruebas cumplen el mismo contrato.                            |
| Segregación de interfaces | `Login` recibe solo usuarios, contraseñas, sesiones y tokens. No existe una interfaz general. |
| Inversión de dependencias | Los casos de uso dependen de interfaces suyas; la infraestructura las implementa.             |

## Decisiones

| Decisión                                    | Motivo                                                                        | Alternativa descartada                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Reporte asíncrono (`202`)                   | La API responde al instante, aunque el cálculo tarde o el worker esté caído.  | Llamar al worker por REST: los dos tendrían que estar disponibles a la vez. |
| RabbitMQ con colas quorum                   | Confirma cada mensaje y tiene reintentos y cola de fallidos sin código extra. | Kafka: pensado para volúmenes y relecturas que aquí no hacen falta.         |
| Relay como proceso aparte                   | Si la cola falla, la API no se entera. Cada uno se escala por separado.       | Publicar desde la API después de guardar: puede perder eventos.             |
| Una base, dos esquemas                      | Cada servicio tiene su usuario y sus tablas, con una sola base que mantener.  | Dos bases: más costo sin beneficio a esta escala.                           |
| Eventos con el estado completo y su versión | Los duplicados y el desorden no hacen daño: gana la versión más alta.         | Eventos con solo el cambio: exigirían orden estricto.                       |
| Versión en cada tarea                       | Dos personas no se pisan los cambios sin enterarse.                           | Bloquear la tarea mientras alguien la edita.                                |
| Kysely                                      | SQL visible, con tipos comprobados al compilar.                               | Un ORM completo: esconde las consultas que aquí importa controlar.          |
| NestJS sobre Fastify                        | Inyección de dependencias y OpenAPI ya resueltos.                             | Fastify solo: habría que construir esa estructura.                          |

## Límites conocidos

- **Los reportes son eventuales.** Pueden no incluir cambios de los últimos segundos; la pantalla lo avisa.
- **Los eventos pueden llegar repetidos.** Se garantiza que llegan al menos una vez, y el worker ignora los repetidos.
- **Eliminar no comprueba la versión.** Borra la tarea aunque alguien la haya editado antes.
- **El orden manual tiene un límite.** Tras unas 500 inserciones seguidas en el mismo hueco, la paginación de esa zona deja de aceptar la posición.
