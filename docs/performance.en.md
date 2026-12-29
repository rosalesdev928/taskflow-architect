# Performance

[Español](performance.md) · [Index](../README.en.md#documents)

## Results

Measured on December 29, 2026 with **one million tasks** of 2000 users, for 30 seconds. The 50 users with the most tasks use the application.

| Measure                        | Result           | Goal                |
| ------------------------------ | ---------------- | ------------------- |
| Requests per second            | 421              | —                   |
| Reads, p95 / p99               | 3.7 ms / 14.0 ms | < 100 ms / < 250 ms |
| Writes, p95 / p99              | 5.7 ms / 18.5 ms | < 150 ms / < 300 ms |
| Sessions, p95                  | 31.3 ms          | < 500 ms            |
| Report from start to end, p95  | 620 ms           | < 3000 ms           |
| Successful checks              | 13,432 of 13,432 | > 99%               |
| Events created / lost / failed | 1954 / 0 / 0     | 0 lost              |

_p95 = 95% of the requests took that long or less._

**How to read it.** 421 per second is the load that was sent, not the maximum it can take; the breaking point was not looked for. Everything ran on a single machine (Apple M1 Max; Docker with 10 CPUs and 8 GB), including the load generator, without Nginx or a real network. Times on a server will be different.

Sessions take longer on purpose: Argon2id makes checking a password slow.

## Repeat the measurement

It needs [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) and Docker.

```bash
npm run test:load                                      # one million tasks, 30 s
RATE=200 DURATION=60s TASKS=300000 npm run test:load   # your own settings
```

It uses its own database, ports and passwords, and deletes them at the end: it does not touch your data. It fails if a goal is missed, an event is lost or an index is missing.

## Main queries

| Query                          | Mean    |
| ------------------------------ | ------- |
| Computing the report (worker)  | 0.77 ms |
| Column of the board, 100 tasks | 0.21 ms |
| Creating a task                | 0.13 ms |
| Deep page of the list          | 0.11 ms |
| First page of the list         | 0.09 ms |
| Editing a task                 | 0.09 ms |

A deep page costs almost the same as the first one, and no task query read the whole table.

## What makes it fast

- **Pages by position, not by number.** The database jumps straight to the place with the index, instead of counting rows.
- **Indexes made for each screen.** See [Database](database.en.md#indexes).
- **The report is computed elsewhere.** It does not keep the API busy.
- **Moving a task changes a single row.** The column is not renumbered.
- **The relay publishes in batches** of up to 100 events.
- **Frontend files cached for a year.** Their name changes with their content.
- **Time limits everywhere.** A query of the API is cut after 5 seconds, so a failure does not pile up requests.

## Known limits

- **The text search** walks the user's tasks, because it has no index of its own. It is not part of the load test.
- **The overview** counts all the tasks of the user on every visit. It is not part of the test either.
- **The API uses up to 10 connections** per process. To grow, add processes.
