import os
import socket
import subprocess
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pika
import psycopg
import pytest
from testcontainers.core.container import DockerContainer

from taskflow_worker.config import Broker, Database

ROOT = Path(__file__).parents[3]
PASSWORD = "test-only"


def eventually(check: Callable[[], object], timeout: float = 20) -> None:
    """Waits until the check returns something truthy."""
    deadline = time.monotonic() + timeout
    while not check():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(0.05)


def accepts(connect: Callable[[], object], *errors: type[Exception]) -> Callable[[], bool]:
    def check() -> bool:
        try:
            connect()
        except errors:
            return False
        return True

    return check


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
        return port


@pytest.fixture(scope="session")
def containers() -> Iterator[tuple[DockerContainer, DockerContainer, Database, Broker]]:
    # A fixed host port, so the database keeps its address when a test restarts it.
    port = free_port()
    postgres = (
        DockerContainer("postgres:18.7-alpine")
        .with_bind_ports(5432, port)
        .with_env("POSTGRES_DB", "taskflow")
        .with_env("POSTGRES_PASSWORD", PASSWORD)
        .with_env("DB_MIGRATOR_PASSWORD", PASSWORD)
        .with_env("DB_API_PASSWORD", PASSWORD)
        .with_env("DB_WORKER_PASSWORD", PASSWORD)
        .with_volume_mapping(
            str(ROOT / "infra/postgres/init-roles.sh"),
            "/docker-entrypoint-initdb.d/10-roles.sh",
            "ro",
        )
    )
    rabbitmq = (
        DockerContainer("rabbitmq:4.4.2-management-alpine")
        .with_exposed_ports(5672)
        .with_env("RABBITMQ_DEFAULT_USER", "taskflow")
        .with_env("RABBITMQ_DEFAULT_PASS", PASSWORD)
    )
    with ThreadPoolExecutor() as pool:
        list(pool.map(lambda container: container.start(), (postgres, rabbitmq)))
    try:
        database = Database("127.0.0.1", port, "taskflow", PASSWORD)
        broker = Broker("127.0.0.1", int(rabbitmq.get_exposed_port(5672)), "taskflow", PASSWORD)
        eventually(accepts(lambda: connect(database).close(), psycopg.OperationalError), 60)
        eventually(
            accepts(
                lambda: pika.Connection(parameters(broker)).close(),
                pika.exceptions.AMQPError,
                OSError,
            ),
            60,
        )
        migrate(database)
        yield postgres, rabbitmq, database, broker
    finally:
        postgres.stop()
        rabbitmq.stop()


def connect(database: Database) -> psycopg.Connection:
    return psycopg.connect(
        host=database.host,
        port=database.port,
        dbname=database.name,
        user=database.user,
        password=database.password,
        autocommit=True,
        connect_timeout=2,
    )


def parameters(broker: Broker) -> pika.ConnectionParameters:
    return pika.ConnectionParameters(
        host=broker.host,
        port=broker.port,
        credentials=pika.PlainCredentials(broker.user, broker.password),
    )


def migrate(database: Database) -> None:
    """The API owns the schema, so the tests run its real migrations."""
    script = ROOT / "apps/api/dist/migrate.js"
    assert script.exists(), "run `npm run build -w @taskflow/api` first"
    subprocess.run(
        ["node", str(script)],
        check=True,
        env={
            "PATH": os.environ["PATH"],
            "POSTGRES_HOST": database.host,
            "POSTGRES_PORT": str(database.port),
            "POSTGRES_DB": database.name,
            "DB_MIGRATOR_PASSWORD": PASSWORD,
        },
    )
