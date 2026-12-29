from collections.abc import Mapping
from typing import Any, LiteralString
from uuid import UUID

import psycopg

from .config import Database
from .events import TaskSnapshot


class StoreUnavailable(Exception):
    """The database cannot be reached; the same work will succeed later."""


# The version check makes duplicated and out-of-order events harmless.
SAVE_TASK = """
INSERT INTO analytics.task_facts AS fact
  (task_id, user_id, version, created_at, completed_at, deleted_at)
VALUES
  (%(task_id)s, %(user_id)s, %(version)s, %(created_at)s, %(completed_at)s, %(deleted_at)s)
ON CONFLICT (task_id) DO UPDATE SET
  version = excluded.version,
  completed_at = excluded.completed_at,
  deleted_at = excluded.deleted_at
WHERE fact.version < excluded.version
"""

# A finished report never changes; a failed one is replaced when its event is replayed.
# Old results go away here, so each user keeps a bounded number of them.
SAVE_REPORT = """
WITH expired AS (
  DELETE FROM analytics.reports
  WHERE user_id = %(user_id)s AND report_id <> %(report_id)s
    AND generated_at < now() - interval '30 days'
)
INSERT INTO analytics.reports AS report
  (report_id, user_id, status, pending, completed, avg_resolution_seconds, generated_at)
SELECT %(report_id)s, %(user_id)s, 'completed',
       count(*) FILTER (WHERE completed_at IS NULL),
       count(completed_at),
       avg(extract(epoch FROM completed_at - created_at)),
       now()
FROM analytics.task_facts
WHERE user_id = %(user_id)s AND deleted_at IS NULL
ON CONFLICT (report_id) DO UPDATE SET
  status = excluded.status,
  pending = excluded.pending,
  completed = excluded.completed,
  avg_resolution_seconds = excluded.avg_resolution_seconds,
  generated_at = excluded.generated_at,
  error = NULL
WHERE report.status = 'failed'
"""

FAIL_REPORT = """
INSERT INTO analytics.reports (report_id, user_id, status, generated_at, error)
VALUES (%(report_id)s, %(user_id)s, 'failed', now(), %(reason)s)
ON CONFLICT (report_id) DO NOTHING
"""


class PostgresStore:
    def __init__(self, config: Database) -> None:
        self._config = config
        self._connection: psycopg.Connection | None = None

    def save_task(self, task: TaskSnapshot) -> None:
        self._execute(SAVE_TASK, task.model_dump())

    def save_report(self, report_id: UUID, user_id: UUID) -> None:
        self._execute(SAVE_REPORT, {"report_id": report_id, "user_id": user_id})

    def fail_report(self, report_id: UUID, user_id: UUID, reason: str) -> None:
        self._execute(FAIL_REPORT, {"report_id": report_id, "user_id": user_id, "reason": reason})

    def close(self) -> None:
        if self._connection is not None:
            self._connection.close()
            self._connection = None

    def _execute(self, query: LiteralString, params: Mapping[str, Any]) -> None:
        # Every operation is a single statement, so autocommit keeps it atomic.
        try:
            if self._connection is None:
                self._connection = self._connect()
            self._connection.execute(query, params)
        except psycopg.Error as error:
            if self._connection is None or self._connection.closed:
                self._connection = None
                raise StoreUnavailable(str(error)) from error
            raise

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(
            host=self._config.host,
            port=self._config.port,
            dbname=self._config.name,
            user=self._config.user,
            password=self._config.password,
            autocommit=True,
            connect_timeout=5,
            options="-c statement_timeout=10000",
            keepalives_idle=10,
            keepalives_interval=5,
            keepalives_count=3,
        )
