import copy
import json
import time
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from threading import Event as Flag
from threading import Thread
from typing import Any
from uuid import uuid4

import pika
import psycopg
import pytest
from testcontainers.core.container import DockerContainer

from taskflow_worker.broker import DEAD_LETTER_QUEUE, QUEUE, declare, load_topology
from taskflow_worker.config import REPO_CONTRACTS, Broker, Database
from taskflow_worker.consumer import Consumer, Stopping
from taskflow_worker.events import Event
from taskflow_worker.handlers import Store, handle
from taskflow_worker.replay import replay
from taskflow_worker.store import PostgresStore

from .conftest import accepts, connect, eventually, parameters

pytestmark = pytest.mark.integration

START = datetime(2026, 1, 1, 10, tzinfo=UTC)
TOPOLOGY: Any = copy.deepcopy(load_topology(REPO_CONTRACTS))
for queue in TOPOLOGY["queues"]:
    if "x-message-ttl" in queue["arguments"]:
        queue["arguments"]["x-message-ttl"] = 100  # Retries wait 10 s in production.


class System:
    """The running worker, seen from the outside: messages go in, rows come out."""

    def __init__(
        self,
        postgres: DockerContainer,
        rabbitmq: DockerContainer,
        database: Database,
        broker: Broker,
    ) -> None:
        self.postgres = postgres
        self.rabbitmq = rabbitmq
        self.database = database
        self.parameters = parameters(broker)
        self.connect()
        declare(self.channel, TOPOLOGY)
        for queue in TOPOLOGY["queues"]:
            self.channel.queue_purge(queue["name"])
        self._workers: list[tuple[Thread, Flag]] = []

    def connect(self) -> None:
        self.connection = pika.Connection(self.parameters)
        self.channel = self.connection.channel()

    def start(self, handler: Callable[[Event, Store], None] = handle) -> None:
        stop = Flag()
        store = PostgresStore(self.database)

        def run() -> None:
            Consumer(self.parameters, TOPOLOGY, store, stop, handler).run()
            store.close()

        thread = Thread(target=run, daemon=True)
        thread.start()
        self._workers.append((thread, stop))

    def stop(self) -> None:
        for _, stop in self._workers:
            stop.set()
        for thread, _ in self._workers:
            thread.join(timeout=10)
            assert not thread.is_alive()
        self._workers.clear()

    def send(self, type_: str, data: object) -> None:
        event = {
            "eventId": str(uuid4()),
            "type": type_,
            "schemaVersion": 1,
            "occurredAt": START.isoformat(),
            "correlationId": "test",
            "data": data,
        }
        self.send_raw(json.dumps(event).encode(), type_)

    def send_raw(self, body: bytes, routing_key: str = "task.created") -> None:
        properties = pika.BasicProperties(message_id=str(uuid4()), type=routing_key)
        self.channel.basic_publish("taskflow.events", routing_key, body, properties)

    def waiting(self, queue: str) -> int:
        return self.channel.queue_declare(queue, passive=True).method.message_count or 0

    def report(self, user: str) -> tuple[Any, ...]:
        """Requests a report and returns (status, pending, completed, average, error)."""
        report_id = str(uuid4())
        self.send("report.requested", {"reportId": report_id, "userId": user})
        eventually(lambda: self.find_report(report_id))
        row = self.find_report(report_id)
        assert row is not None
        return row

    def find_report(self, report_id: str) -> tuple[Any, ...] | None:
        with connect(self.database) as connection:
            return connection.execute(
                "SELECT status, pending, completed, avg_resolution_seconds, error"
                " FROM analytics.reports WHERE report_id = %s",
                [report_id],
            ).fetchone()


@pytest.fixture
def system(
    containers: tuple[DockerContainer, DockerContainer, Database, Broker],
) -> Iterator[System]:
    system = System(*containers)
    yield system
    system.stop()
    system.connection.close()


def task(user: str, version: int = 1, **changes: object) -> dict[str, Any]:
    return {
        "taskId": str(uuid4()),
        "userId": user,
        "version": version,
        "createdAt": START.isoformat(),
        "completedAt": None,
        "deletedAt": None,
        **changes,
    }


def after(**delta: float) -> str:
    return (START + timedelta(**delta)).isoformat()


def test_reports_pending_completed_and_average_time(system: System) -> None:
    system.start()
    user = str(uuid4())
    for hours in (1, 3):
        created = task(user)
        system.send("task.created", created)
        system.send("task.completed", {**created, "version": 2, "completedAt": after(hours=hours)})
    system.send("task.created", task(user))
    system.send("task.created", task(str(uuid4())))  # Another user's task does not count.
    assert system.report(user) == ("completed", 1, 2, 7200.0, None)


def test_reports_no_average_without_completed_tasks(system: System) -> None:
    system.start()
    assert system.report(str(uuid4())) == ("completed", 0, 0, None, None)


def test_forgets_reports_after_30_days(system: System) -> None:
    system.start()
    user = str(uuid4())
    old, recent = str(uuid4()), str(uuid4())
    with connect(system.database) as connection:
        for report_id, days in ((old, 31), (recent, 29)):
            connection.execute(
                "INSERT INTO analytics.reports (report_id, user_id, status, generated_at)"
                " VALUES (%s, %s, 'failed', now() - make_interval(days => %s))",
                [report_id, user, days],
            )
    system.report(user)
    assert system.find_report(old) is None
    assert system.find_report(recent) is not None


def test_ignores_duplicated_and_late_events(system: System) -> None:
    system.start()
    user = str(uuid4())
    done = task(user, 2, completedAt=after(hours=1))
    reopened = task(user, 3)
    deleted = task(user, 2, deletedAt=after(hours=1))
    system.send("task.completed", done)
    system.send("task.completed", done)
    system.send("task.created", {**done, "version": 1, "completedAt": None})
    system.send("task.reopened", reopened)
    system.send("task.completed", {**reopened, "version": 2, "completedAt": after(hours=9)})
    system.send("task.deleted", deleted)
    system.send("task.created", {**deleted, "version": 1, "deletedAt": None})
    assert system.report(user) == ("completed", 1, 1, 3600.0, None)


def test_moves_invalid_messages_aside_and_goes_on(system: System) -> None:
    system.start()
    user = str(uuid4())
    system.send_raw(b"not json")
    system.send("task.completed", task(user))
    assert system.report(user)[0] == "completed"
    eventually(lambda: system.waiting(DEAD_LETTER_QUEUE) == 2)


def test_retries_a_failure_until_it_works(system: System) -> None:
    attempts: list[Event] = []

    def flaky(event: Event, store: Store) -> None:
        attempts.append(event)
        if len(attempts) < 4:
            raise RuntimeError("temporary")
        handle(event, store)

    system.start(flaky)
    assert system.report(str(uuid4()))[0] == "completed"
    assert len(attempts) == 4
    assert system.waiting(DEAD_LETTER_QUEUE) == 0


def test_gives_up_after_five_attempts_and_can_be_replayed(system: System) -> None:
    attempts: list[Event] = []

    def broken(event: Event, store: Store) -> None:
        attempts.append(event)
        raise RuntimeError("password=hunter2")

    system.start(broken)
    report_id, user = str(uuid4()), str(uuid4())
    system.send("report.requested", {"reportId": report_id, "userId": user})
    eventually(lambda: system.waiting(DEAD_LETTER_QUEUE) == 1)
    assert len(attempts) == 5
    assert system.find_report(report_id) == ("failed", None, None, None, "RuntimeError")
    system.stop()

    for _ in range(25):  # Looking must never use up the message.
        assert replay(system.parameters, TOPOLOGY, limit=10, dry_run=True) == 1
        # RabbitMQ gives the message back shortly after the connection closes.
        eventually(lambda: system.waiting(DEAD_LETTER_QUEUE) == 1)
    system.start()
    assert replay(system.parameters, TOPOLOGY, limit=10, dry_run=False) == 1
    eventually(lambda: system.find_report(report_id) == ("completed", 0, 0, None, None))
    assert system.waiting(DEAD_LETTER_QUEUE) == 0


def test_gives_up_on_an_event_that_kills_the_worker(system: System) -> None:
    def die(event: Event, store: Store) -> None:
        raise Stopping  # As in a crash, the connection closes and nothing is settled.

    report_id = str(uuid4())
    system.send("report.requested", {"reportId": report_id, "userId": str(uuid4())})

    def dies_again() -> bool:
        system.start(die)
        time.sleep(0.1)
        system.stop()
        return system.waiting(DEAD_LETTER_QUEUE) == 1

    eventually(dies_again, 60)
    assert (system.find_report(report_id) or ())[0] == "failed"


def test_waits_for_the_database_without_discarding_events(system: System) -> None:
    system.start()
    user = str(uuid4())
    assert system.report(user)[1] == 0
    container = system.postgres.get_wrapped_container()
    container.stop(timeout=5)
    for _ in range(30):
        system.send("task.created", task(user))
    time.sleep(3)
    container.start()
    eventually(accepts(lambda: connect(system.database).close(), psycopg.OperationalError), 30)
    assert system.report(user) == ("completed", 30, 0, None, None)
    assert system.waiting(DEAD_LETTER_QUEUE) == 0


def test_stops_while_the_database_is_down_and_keeps_the_event(system: System) -> None:
    unreachable = Database("127.0.0.1", 1, "taskflow", "unused")
    stop = Flag()
    consumer = Consumer(system.parameters, TOPOLOGY, PostgresStore(unreachable), stop)
    thread = Thread(target=consumer.run, daemon=True)
    thread.start()
    user = str(uuid4())
    system.send("task.created", task(user))
    time.sleep(1)
    stop.set()
    thread.join(timeout=10)
    assert not thread.is_alive()
    # RabbitMQ gives the message back shortly after the connection closes.
    eventually(lambda: system.waiting(QUEUE) == 1)
    system.start()
    assert system.report(user)[1] == 1


def test_reconnects_after_losing_the_broker_connection(system: System) -> None:
    system.start()
    user = str(uuid4())
    assert system.report(user)[1] == 0
    system.rabbitmq.exec(["rabbitmqctl", "close_all_connections", "test"])
    system.connect()
    system.send("task.created", task(user))
    assert system.report(user)[1] == 1


def test_shares_the_work_between_workers(system: System) -> None:
    for _ in range(3):
        system.start()
    user = str(uuid4())
    for _ in range(100):
        created = task(user)
        system.send("task.created", created)
        system.send("task.completed", {**created, "version": 2, "completedAt": after(minutes=1)})
    eventually(lambda: system.report(user) == ("completed", 0, 100, 60.0, None))
