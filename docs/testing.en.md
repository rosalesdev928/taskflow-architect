# Testing

[Español](testing.md) · [Index](../README.en.md#documents)

## Summary

Last full run: December 29, 2026.

| Suite            | Tests        | Tool                       | Needs                       |
| ---------------- | ------------ | -------------------------- | --------------------------- |
| Contracts        | 22           | Vitest                     | Nothing                     |
| API, unit        | 48           | Vitest                     | Nothing                     |
| API, integration | 127          | Vitest and Testcontainers  | Docker                      |
| Worker           | 48           | pytest and Testcontainers  | Docker and the compiled API |
| Frontend         | 77           | Vitest and Testing Library | Nothing                     |
| Black box        | 85           | pytest                     | The running system          |
| Browser          | 21           | Playwright and axe         | The running system          |
| Infrastructure   | 9            | Bash script                | The running system          |
| Load             | 7 thresholds | k6                         | Docker and k6               |

The integration tests use real PostgreSQL, Redis and RabbitMQ in temporary containers, not simulations.

## Run them

```bash
npm ci

# Contracts, API and frontend
npm test
npm run test:unit -w @taskflow/api    # only unit tests, without Docker

# Worker
npm run build -w @taskflow/api
(cd apps/worker && uv run pytest)

# Style and types
npm run lint && npm run typecheck
(cd apps/worker && uv run ruff check . && uv run mypy src tests)
```

The ones that need the running system create many accounts, so it is started with high limits:

```bash
RATE_LIMIT_AUTH=5000 RATE_LIMIT_DEFAULT=5000 RATE_LIMIT_REPORT=5000 \
  docker compose up --build --wait -d

(cd tests/blackbox && uv run pytest)
(cd tests/e2e && npm ci && npx playwright install chromium && npm test)
npm run infra:check
```

Afterwards, `docker compose up --wait -d` brings the normal limits back. These tests leave test accounts in the database. The load test uses its own temporary database: see [Performance](performance.en.md).

## What each one checks

**Contracts.** The valid and invalid examples of events. The worker uses the same ones.

**API, unit.** The rules and the use cases of the tasks with their events, the settings, the tokens and the limits, without a database.

**API, integration.** The hard cases:

- several edits, registrations or creations at once;
- refreshing and signing out at the same time;
- the task and its event are saved together or not at all;
- RabbitMQ, Redis or PostgreSQL down, and several relays at once without losing or repeating.

**Worker.** Repeated, late and invalid messages; retries, dead letter queue and replay; loss of the database or the queue.

**Frontend.** Session, forms, moves, conflicts, errors and language.

**Black box.** They know the API only through its OpenAPI document and HTTP. They check that what it promises matches what it does. More in their [README](../tests/blackbox/README.md).

**Browser.** Real journeys on desktop and phone: planning a task, dragging it, requesting a report, two tabs, an edit conflict, projects, changing the language and accessibility. Dragging with the mouse is only tested on desktop.

**Infrastructure.** Permissions of each database user, access to Redis and RabbitMQ, and that nobody can fake their address.

## Continuous integration

[`ci.yml`](../.github/workflows/ci.yml) runs on every pull request and on `main`:

| Job         | What it does                                                                  |
| ----------- | ----------------------------------------------------------------------------- |
| `quality`   | Style, types, build, tests and npm audit                                      |
| `worker`    | Style, types, tests and Python audit                                          |
| `secrets`   | Looks for secrets in the whole history                                        |
| `system`    | Starts everything and runs infrastructure, Trivy, black-box and browser tests |
| `terraform` | Format, validation, tests and security analysis of AWS                        |
