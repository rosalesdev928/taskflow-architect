# API

[English](api.en.md) · [Índice](../README.md#documentos)

La base es `/api/v1`. La referencia completa, con todos los campos y un botón para probar, está en <http://localhost:8088/api/docs>; el documento OpenAPI, en `/api/docs-json`.

## Endpoints

| Método y ruta                           | Qué hace                                          | Éxito                                |
| --------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `POST /auth/register`                   | Crea una cuenta                                   | `201`                                |
| `POST /auth/login`                      | Entrega el token de acceso y la cookie            | `200`                                |
| `POST /auth/refresh`                    | Renueva el token con la cookie                    | `200`                                |
| `POST /auth/logout`                     | Cierra la sesión                                  | `204`                                |
| `GET /users/me`                         | Usuario actual                                    | `200`                                |
| `POST /tasks`                           | Crea una tarea                                    | `201`, o `200` si se repite la clave |
| `GET /tasks`                            | Lista, con filtros y páginas                      | `200`                                |
| `GET /tasks/summary`                    | Totales, vencidas y completadas por día (14 días) | `200`                                |
| `GET /tasks/:id`                        | Una tarea                                         | `200`                                |
| `PATCH /tasks/:id`                      | Edita el contenido                                | `200`                                |
| `PATCH /tasks/:id/status`               | Cambia el estado                                  | `200`                                |
| `PATCH /tasks/:id/place`                | Mueve la tarea de columna o de lugar              | `200`                                |
| `GET /tasks/:id/activity`               | Últimos 50 cambios                                | `200`                                |
| `DELETE /tasks/:id`                     | Elimina                                           | `204`                                |
| `POST /projects`, `GET /projects`       | Crea y lista proyectos (máximo 50)                | `201`, `200`                         |
| `GET`, `PATCH`, `DELETE /projects/:id`  | Lee, edita y elimina; las tareas se conservan     | `200`, `200`, `204`                  |
| `POST /reports`                         | Pide un reporte                                   | `202`                                |
| `GET /reports/:id`                      | Estado y resultado del reporte                    | `200`                                |
| `GET /health/live`, `GET /health/ready` | El proceso vive; la base responde                 | `200`                                |

Salvo `auth` y `health`, todo exige `Authorization: Bearer <token>`.

## Ejemplo completo

```bash
API=http://localhost:8088/api/v1
JSON='content-type: application/json'

curl -s $API/auth/register -H "$JSON" -d '{"email":"ana@example.com","password":"una-clave-larga"}'

TOKEN=$(curl -s $API/auth/login -H "$JSON" \
  -d '{"email":"ana@example.com","password":"una-clave-larga"}' | jq -r .accessToken)
AUTH="authorization: Bearer $TOKEN"

ID=$(curl -s $API/tasks -H "$AUTH" -H "$JSON" -H "idempotency-key: $(uuidgen)" \
  -d '{"title":"Revisar el contrato","priority":"high"}' | jq -r .id)

curl -s -X PATCH $API/tasks/$ID/status -H "$AUTH" -H "$JSON" \
  -d '{"version":1,"status":"completed"}'

REPORT=$(curl -s -X POST $API/reports -H "$AUTH" | jq -r .id)
sleep 3
curl -s $API/reports/$REPORT -H "$AUTH" | jq .metrics
```

El último comando muestra algo como `{"pending": 0, "completed": 1, "avgResolutionSeconds": 0.41}`.

## Cuentas

El correo no distingue mayúsculas. La contraseña tiene entre 10 y 128 caracteres.

## Crear y editar

| Campo         | Regla                                            |
| ------------- | ------------------------------------------------ |
| `title`       | Obligatorio, de 1 a 200 caracteres               |
| `description` | Hasta 2000 caracteres                            |
| `priority`    | `low`, `medium` (inicial) o `high`               |
| `dueDate`     | Un día, como `2026-01-31`, o `null`              |
| `labels`      | Hasta 5, de 30 caracteres cada una               |
| `checklist`   | Hasta 30 pasos: `{"text": "...", "done": false}` |
| `projectId`   | Un proyecto propio, o `null`                     |

Un campo desconocido se rechaza con `400`. Una tarea puede pasar de cualquier estado a otro distinto.

Para mover una tarea, `PATCH /tasks/:id/place` recibe `version`, `status` y `afterId`: la tarea que queda justo encima, o `null` para ponerla primera.

## Reglas comunes

**Versión.** `PATCH /tasks/:id`, `/status` y `/place` exigen la `version` leída. Si la tarea cambió, responden `409`: hay que volver a leerla.

**Idempotencia.** Con `Idempotency-Key`, repetir la misma creación devuelve la tarea original. Usar la clave con otro contenido responde `422`.

**Páginas.** `GET /tasks?limit=20` devuelve `nextCursor`; envíalo como `cursor` para la página siguiente. El máximo es 100. No se saltan ni se repiten tareas aunque se creen otras mientras tanto.

**Filtros.** `status`, `priority`, `projectId` y `search`, que busca en el título, la descripción y las etiquetas.

**Recursos ajenos.** Responden `404`, para no revelar que existen.

## Errores

Todos tienen el mismo formato (RFC 9457, `application/problem+json`):

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "The request is not valid",
  "errors": ["title must be longer than or equal to 1 characters"],
  "requestId": "0f6c2f0e-6a57-4c0c-8a53-1f7f0b6c1f11"
}
```

`requestId` permite encontrar la solicitud en los logs de cada servicio.

| Código              | Significado                                                                                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`               | Datos no válidos                                                                                                                                                                              |
| `401`               | Falta el token, venció o la contraseña es incorrecta                                                                                                                                          |
| `403`               | La solicitud viene de un sitio no permitido                                                                                                                                                   |
| `404`               | No existe o es de otro usuario                                                                                                                                                                |
| `409`               | La solicitud choca con el estado actual: versión desactualizada, la tarea ya tiene ese estado, la tarea de encima ya no está, correo registrado, límite de proyectos o sesión recién renovada |
| `413`               | El contenido supera 64 KB                                                                                                                                                                     |
| `422`               | Clave de idempotencia usada con otro contenido                                                                                                                                                |
| `429`               | Demasiadas solicitudes; `Retry-After` dice cuántos segundos esperar                                                                                                                           |
| `500`               | Error inesperado; también si la base de datos no responde                                                                                                                                     |
| `502`, `503`, `504` | Nginx no logra comunicarse con la API. `/health/ready` también responde `503` sin base de datos                                                                                               |

## Límites de uso

| Qué                                  | Límite                                        |
| ------------------------------------ | --------------------------------------------- |
| Registro e inicio de sesión          | 10 por minuto por dirección                   |
| Inicio de sesión en una misma cuenta | 20 cada 15 minutos, desde cualquier dirección |
| Reportes                             | 10 por minuto por usuario                     |
| Todo lo demás                        | 300 por minuto por usuario                    |
