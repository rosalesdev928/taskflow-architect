# Pruebas

[English](testing.en.md) · [Índice](../README.md#documentos)

## Resumen

Última ejecución completa: 29 de diciembre de 2026.

| Suite            | Pruebas    | Herramienta              | Necesita                  |
| ---------------- | ---------- | ------------------------ | ------------------------- |
| Contratos        | 22         | Vitest                   | Nada                      |
| API, unitarias   | 48         | Vitest                   | Nada                      |
| API, integración | 128        | Vitest y Testcontainers  | Docker                    |
| Worker           | 48         | pytest y Testcontainers  | Docker y la API compilada |
| Frontend         | 77         | Vitest y Testing Library | Nada                      |
| Caja negra       | 85         | pytest                   | El sistema en marcha      |
| Navegador        | 21         | Playwright y axe         | El sistema en marcha      |
| Infraestructura  | 9          | Script de Bash           | El sistema en marcha      |
| Carga            | 7 umbrales | k6                       | Docker y k6               |

Las de integración usan PostgreSQL, Redis y RabbitMQ reales en contenedores temporales, no simulaciones.

## Ejecutar

```bash
npm ci

# Contratos, API y frontend
npm test
npm run test:unit -w @taskflow/api    # solo unitarias, sin Docker

# Worker
npm run build -w @taskflow/api
(cd apps/worker && uv run pytest)

# Estilo y tipos
npm run lint && npm run typecheck
(cd apps/worker && uv run ruff check . && uv run mypy src tests)
```

Las que necesitan el sistema en marcha crean muchas cuentas, así que se levanta con límites altos:

```bash
RATE_LIMIT_AUTH=5000 RATE_LIMIT_DEFAULT=5000 RATE_LIMIT_REPORT=5000 \
  docker compose up --build --wait -d

(cd tests/blackbox && uv run pytest)
(cd tests/e2e && npm ci && npx playwright install chromium && npm test)
npm run infra:check
```

Después, `docker compose up --wait -d` devuelve los límites normales. Estas pruebas dejan cuentas de prueba en la base. La prueba de carga usa su propia base temporal: ver [Rendimiento](performance.md).

## Qué comprueba cada una

**Contratos.** Los ejemplos válidos e inválidos de eventos. El worker usa los mismos.

**API, unitarias.** Las reglas y los casos de uso de las tareas con sus eventos, la configuración, los tokens y los límites, sin base de datos.

**API, integración.** Los casos difíciles:

- varias ediciones, registros o creaciones a la vez;
- renovar y cerrar sesión al mismo tiempo;
- la tarea y su evento se guardan juntos o no se guardan;
- RabbitMQ, Redis o PostgreSQL caídos, y varios relays a la vez sin perder ni repetir.

**Worker.** Mensajes repetidos, atrasados y no válidos; reintentos, cola de fallidos y reproceso; pérdida de la base o de la cola.

**Frontend.** Sesión, formularios, movimientos, conflictos, errores e idioma.

**Caja negra.** Solo conocen la API por su documento OpenAPI y HTTP. Comprueban que lo que promete coincide con lo que hace. Más en su [README](../tests/blackbox/README.md).

**Navegador.** Recorridos reales en escritorio y celular: planificar una tarea, arrastrarla, pedir un reporte, dos pestañas, conflicto de edición, proyectos, cambio de idioma y accesibilidad. Arrastrar con el ratón solo se prueba en escritorio.

**Infraestructura.** Permisos de cada usuario de la base, acceso a Redis y RabbitMQ, y que nadie pueda falsear su dirección.

## Integración continua

[`ci.yml`](../.github/workflows/ci.yml) corre en cada pull request y en `main`:

| Trabajo     | Qué hace                                                            |
| ----------- | ------------------------------------------------------------------- |
| `quality`   | Estilo, tipos, compilación, pruebas y auditoría de npm              |
| `worker`    | Estilo, tipos, pruebas y auditoría de Python                        |
| `secrets`   | Busca secretos en todo el historial                                 |
| `system`    | Levanta todo y corre infraestructura, Trivy, caja negra y navegador |
| `terraform` | Formato, validación, pruebas y análisis de seguridad de AWS         |
