# API

[Español](api.md) · [Index](../README.en.md#documents)

The base is `/api/v1`. The full reference, with every field and a button to try it, is at <http://localhost:8088/api/docs>; the OpenAPI document, at `/api/docs-json`.

## Endpoints

| Method and path                         | What it does                                    | Success                            |
| --------------------------------------- | ----------------------------------------------- | ---------------------------------- |
| `POST /auth/register`                   | Creates an account                              | `201`                              |
| `POST /auth/login`                      | Returns the access token and the cookie         | `200`                              |
| `POST /auth/refresh`                    | Renews the token with the cookie                | `200`                              |
| `POST /auth/logout`                     | Ends the session                                | `204`                              |
| `GET /users/me`                         | Current user                                    | `200`                              |
| `POST /tasks`                           | Creates a task                                  | `201`, or `200` if the key repeats |
| `GET /tasks`                            | List, with filters and pages                    | `200`                              |
| `GET /tasks/summary`                    | Totals, overdue and completed per day (14 days) | `200`                              |
| `GET /tasks/:id`                        | One task                                        | `200`                              |
| `PATCH /tasks/:id`                      | Edits the content                               | `200`                              |
| `PATCH /tasks/:id/status`               | Changes the status                              | `200`                              |
| `PATCH /tasks/:id/place`                | Moves the task to another column or place       | `200`                              |
| `GET /tasks/:id/activity`               | Last 50 changes                                 | `200`                              |
| `DELETE /tasks/:id`                     | Deletes                                         | `204`                              |
| `POST /projects`, `GET /projects`       | Creates and lists projects (50 at most)         | `201`, `200`                       |
| `GET`, `PATCH`, `DELETE /projects/:id`  | Reads, edits and deletes; the tasks are kept    | `200`, `200`, `204`                |
| `POST /reports`                         | Requests a report                               | `202`                              |
| `GET /reports/:id`                      | Status and result of the report                 | `200`                              |
| `GET /health/live`, `GET /health/ready` | The process is alive; the database answers      | `200`                              |

Except for `auth` and `health`, everything requires `Authorization: Bearer <token>`.

## Complete example

```bash
API=http://localhost:8088/api/v1
JSON='content-type: application/json'

curl -s $API/auth/register -H "$JSON" -d '{"email":"ana@example.com","password":"a-long-password"}'

TOKEN=$(curl -s $API/auth/login -H "$JSON" \
  -d '{"email":"ana@example.com","password":"a-long-password"}' | jq -r .accessToken)
AUTH="authorization: Bearer $TOKEN"

ID=$(curl -s $API/tasks -H "$AUTH" -H "$JSON" -H "idempotency-key: $(uuidgen)" \
  -d '{"title":"Review the contract","priority":"high"}' | jq -r .id)

curl -s -X PATCH $API/tasks/$ID/status -H "$AUTH" -H "$JSON" \
  -d '{"version":1,"status":"completed"}'

REPORT=$(curl -s -X POST $API/reports -H "$AUTH" | jq -r .id)
sleep 3
curl -s $API/reports/$REPORT -H "$AUTH" | jq .metrics
```

The last command shows something like `{"pending": 0, "completed": 1, "avgResolutionSeconds": 0.41}`.

## Accounts

The email is case-insensitive. The password has 10 to 128 characters.

## Creating and editing

| Field         | Rule                                             |
| ------------- | ------------------------------------------------ |
| `title`       | Required, 1 to 200 characters                    |
| `description` | Up to 2000 characters                            |
| `priority`    | `low`, `medium` (initial) or `high`              |
| `dueDate`     | A day, such as `2026-01-31`, or `null`           |
| `labels`      | Up to 5, of 30 characters each                   |
| `checklist`   | Up to 30 steps: `{"text": "...", "done": false}` |
| `projectId`   | One of your projects, or `null`                  |

An unknown field is rejected with `400`. A task can go from any status to a different one.

To move a task, `PATCH /tasks/:id/place` takes `version`, `status` and `afterId`: the task that ends right above, or `null` to put it first.

## Common rules

**Version.** `PATCH /tasks/:id`, `/status` and `/place` require the `version` you read. If the task changed, they answer `409`: read it again.

**Idempotency.** With `Idempotency-Key`, repeating the same creation returns the original task. Using the key with other content answers `422`.

**Pages.** `GET /tasks?limit=20` returns `nextCursor`; send it as `cursor` for the next page. The maximum is 100. No task is skipped or repeated, even if others are created meanwhile.

**Filters.** `status`, `priority`, `projectId` and `search`, which looks in the title, the description and the labels.

**Resources of others.** They answer `404`, so as not to reveal that they exist.

## Errors

They all have the same format (RFC 9457, `application/problem+json`):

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

`requestId` lets you find the request in the logs of every service.

| Code                | Meaning                                                                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`               | Invalid data                                                                                                                                                                             |
| `401`               | The token is missing or expired, or the password is wrong                                                                                                                                |
| `403`               | The request comes from a site that is not allowed                                                                                                                                        |
| `404`               | It does not exist or belongs to another user                                                                                                                                             |
| `409`               | The request clashes with the current state: stale version, the task already has that status, the task above is gone, email already registered, project limit or a session just refreshed |
| `413`               | The content is over 64 KB                                                                                                                                                                |
| `422`               | Idempotency key used with other content                                                                                                                                                  |
| `429`               | Too many requests; `Retry-After` says how many seconds to wait                                                                                                                           |
| `500`               | Unexpected error; also when the database does not answer                                                                                                                                 |
| `502`, `503`, `504` | Nginx cannot reach the API. `/health/ready` also answers `503` without a database                                                                                                        |

## Rate limits

| What                        | Limit                                 |
| --------------------------- | ------------------------------------- |
| Registration and sign-in    | 10 per minute per address             |
| Sign-in to the same account | 20 every 15 minutes, from any address |
| Reports                     | 10 per minute per user                |
| Everything else             | 300 per minute per user               |
