import os
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

REPO_CONTRACTS = Path(__file__).parents[4] / "contracts"


@dataclass(frozen=True)
class Database:
    host: str
    port: int
    name: str
    password: str
    user: str = "taskflow_worker"


@dataclass(frozen=True)
class Broker:
    host: str
    port: int
    user: str
    password: str
    tls: bool = False


@dataclass(frozen=True)
class Config:
    database: Database
    broker: Broker
    contracts_dir: Path
    log_level: str
    heartbeat_file: Path | None


def load_config(env: Mapping[str, str] = os.environ) -> Config:
    def required(name: str) -> str:
        value = env.get(name)
        if not value:
            raise ValueError(f"Missing environment variable {name}")
        return value

    return Config(
        database=Database(
            host=env.get("POSTGRES_HOST") or "localhost",
            port=int(env.get("POSTGRES_PORT") or 5432),
            name=required("POSTGRES_DB"),
            password=required("DB_WORKER_PASSWORD"),
        ),
        broker=Broker(
            host=env.get("RABBITMQ_HOST") or "localhost",
            port=int(env.get("RABBITMQ_PORT") or 5672),
            user=required("RABBITMQ_USER"),
            password=required("RABBITMQ_PASSWORD"),
            tls=env.get("RABBITMQ_TLS") == "true",
        ),
        contracts_dir=Path(env.get("CONTRACTS_DIR") or REPO_CONTRACTS),
        log_level=(env.get("LOG_LEVEL") or "info").upper(),
        heartbeat_file=Path(env["HEARTBEAT_FILE"]) if env.get("HEARTBEAT_FILE") else None,
    )
