# Phases

[Español](phases.md) · [Index](../README.en.md#documents)

The project was built in parts, each one checked before going on. First the contracts and the backend; then, what depends on them.

| Phase                | What was built                                                                    | How it was checked                                                                 |
| -------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **0. Base**          | Structure, style rules, event contracts, data services and CI                     | The services start healthy and the database permissions are the intended ones      |
| **1. API**           | Accounts, sessions with refresh, tasks, rate limits and OpenAPI                   | Integration with real PostgreSQL and Redis, cross access and simultaneous requests |
| **2. Messaging**     | Outbox, relay and report requests                                                 | RabbitMQ turned off and on, and several relays at once, without losing events      |
| **3. Worker**        | Metrics, reports, retries, dead letter queue and replay                           | Repeated, unordered and invalid messages; database down                            |
| **4. Frontend**      | Session, tasks and report                                                         | Component tests, with errors and an expired session                                |
| **5. Integration**   | Images without root, Nginx, Linux installer, backups, black-box and browser tests | The complete system in containers, end to end                                      |
| **6. Observability** | Metrics, traces, dashboard and alerts                                             | A single trace joins the request, the relay and the worker                         |
| **7. AWS**           | Diagram, Terraform and least-privilege roles                                      | Validation, simulated tests and security analysis; not deployed                    |
| **8. Hardening**     | Load test and security review                                                     | Time goals met and no event lost                                                   |
| **Interface**        | Redesign, projects, steps, manual order, history, overview, themes and languages  | Browser and accessibility tests on desktop and phone                               |
| **9. Documentation** | These documents, in Spanish and English                                           | Installation from a clean copy following only the README                           |

## Problems found on the way

The tests and reviews found real faults. These taught the most:

- **Signing out while another tab was refreshing** could leave a live token. Changes to the same session now go one at a time.
- **An idempotency key reused** with other content returned the wrong task. It now answers `422`.
- **The rate limit could be avoided** by sending a fake address in a header. Nginx now overwrites it and a test watches over it.
- **Losing the connection to the database or the queue** stopped some processes. They now reconnect by themselves.
- **A message with a made-up type** could create endless metrics. They are now grouped as unknown.
- **Restoring a backup from an earlier version** failed halfway. A script now replaces everything or nothing.

The detail is in the Git history, with one commit per change.
