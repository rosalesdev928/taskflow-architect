# TaskFlow Architect

[English](README.en.md)

Gestor de tareas hecho con tres servicios: una **API en TypeScript** (NestJS), un **worker en Python** que calcula métricas y un **frontend en React**. Se comunican por REST y por una cola de RabbitMQ.

![Tablero de TaskFlow](docs/images/board.png)

## Ejecutar

Solo hace falta Docker con Compose.

```bash
docker compose up --build
```

Las contraseñas se generan solas en el primer arranque; no hay ninguna en el código. Abre <http://localhost:8088> y crea una cuenta. La API se puede probar en <http://localhost:8088/api/docs>.

Para sumar métricas, trazas y paneles, o si algo no arranca, mira [Ejecutar el proyecto](docs/running.md).

Para detenerlo: `docker compose down`. Los datos se conservan.

## Recorrido de dos minutos

1. Crea una cuenta, agrega unas tareas y arrástralas a **Completadas**.
2. Entra a **Resumen** y genera el reporte: lo calcula el worker de Python con los eventos que recibió por la cola.
3. Detén el worker con `docker compose stop worker` y pide otro reporte. La aplicación sigue funcionando y el reporte espera.
4. Arráncalo con `docker compose start worker`: el reporte se completa solo.

## Arquitectura

```mermaid
flowchart LR
  U[Navegador] --> N[Nginx<br/>frontend y proxy]
  N -->|/api| A[API<br/>NestJS]
  A --> C[(Redis<br/>límites de uso)]
  A -->|"tarea + evento,<br/>una transacción"| P[(PostgreSQL<br/>app)]
  R[Relay] -->|lee el outbox| P
  R -->|publica| Q[[RabbitMQ]]
  Q --> W[Worker<br/>Python]
  W --> M[(PostgreSQL<br/>analytics)]
  A -->|lee reportes| M
```

Guardar una tarea y avisar al worker ocurre en una sola transacción. Si RabbitMQ se cae, la API sigue funcionando y los eventos esperan sin perderse.

## Decisiones y patrones

| Patrón                | Para qué se usa                                                            |
| --------------------- | -------------------------------------------------------------------------- |
| Puertos y adaptadores | Las reglas de negocio no conocen NestJS, SQL ni RabbitMQ.                  |
| Repository            | Los casos de uso se prueban sin base de datos.                             |
| Unit of Work          | La tarea, su historial y su evento se guardan juntos, o no se guarda nada. |
| Transactional Outbox  | Ningún evento se pierde entre la base de datos y la cola.                  |
| Strategy              | El worker elige el manejador según el tipo de evento, sin cadenas de `if`. |

Los motivos, las alternativas descartadas y cómo se aplica SOLID están en [Arquitectura](docs/architecture.md).

## Pruebas

```bash
npm ci
npm test
```

Prueban los contratos, la API y el frontend. Hace falta Node.js 22 o superior y Docker, porque la API se prueba con PostgreSQL, Redis y RabbitMQ reales. También hay pruebas del worker, de caja negra, de navegador, de infraestructura y de carga: ver [Pruebas](docs/testing.md).

## Documentos

| Documento                               | Contenido                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------- |
| [Ejecutar el proyecto](docs/running.md) | Requisitos, puertos, configuración, desarrollo local y problemas comunes    |
| [Arquitectura](docs/architecture.md)    | Servicios, capas, patrones, SOLID y decisiones                              |
| [Cómo funciona](docs/how-it-works.md)   | Recorridos completos: sesión, tareas, reporte y qué pasa cuando algo falla  |
| [Base de datos](docs/database.md)       | Tablas, relaciones, índices, permisos y migraciones                         |
| [API](docs/api.md)                      | Endpoints, errores, paginación, versiones y ejemplos                        |
| [Worker](docs/worker.md)                | Eventos, métricas, reintentos y mensajes fallidos                           |
| [Frontend](docs/frontend.md)            | Pantallas, sesión, datos, idiomas y accesibilidad                           |
| [Seguridad](docs/security.md)           | Controles, permisos y riesgos aceptados                                     |
| [Pruebas](docs/testing.md)              | Qué prueba cada suite, cómo correrla y CI                                   |
| [Rendimiento](docs/performance.md)      | Resultados medidos con un millón de tareas                                  |
| [Observabilidad](docs/observability.md) | Logs, métricas, trazas y alertas                                            |
| [Linux](docs/linux.md)                  | Instalación en un servidor, usuarios, permisos, Nginx y copias de seguridad |
| [AWS](docs/aws.md)                      | Diagrama y Terraform; no está desplegado                                    |
| [Fases](docs/phases.md)                 | Cómo se construyó, paso a paso                                              |

## Estructura

```text
apps/api         API y relay (TypeScript)
apps/worker      Worker (Python)
apps/web         Frontend (React)
contracts        Formato de los eventos, compartido por la API y el worker
infra            Docker, Nginx, Linux, AWS, observabilidad y prueba de carga
tests            Pruebas de caja negra y de navegador
docs             Documentación
```

## Con una semana más

1. **Recuperar la contraseña y verificar el correo.** Hoy no existen, porque requieren un servicio de envío.
2. **Despliegue continuo.** El CI prueba todo, pero no publica imágenes ni despliega en AWS.
3. **Reporte sin consultas repetidas.** El navegador pregunta cada 2 segundos; con Server-Sent Events lo recibiría al terminar.
4. **Índice de texto para la búsqueda.** Hoy recorre las tareas del usuario; con `pg_trgm` seguiría rápida en cuentas muy grandes.
5. **Avisos de alertas.** Las alertas se ven en Grafana, pero no llegan a nadie; falta Alertmanager.
6. **Copias de seguridad fuera del servidor**, con una restauración de prueba automática.
