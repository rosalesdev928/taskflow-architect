import pytest

from taskflow_worker.config import load_config

ENV = {
    "POSTGRES_DB": "taskflow",
    "DB_WORKER_PASSWORD": "db",
    "RABBITMQ_USER": "user",
    "RABBITMQ_PASSWORD": "rabbit",
}


def test_uses_local_defaults() -> None:
    config = load_config(ENV)
    assert (config.database.host, config.database.port) == ("localhost", 5432)
    assert (config.contracts_dir / "messaging.v1.json").exists()


@pytest.mark.parametrize("name", ENV)
def test_names_the_missing_variable(name: str) -> None:
    with pytest.raises(ValueError, match=name):
        load_config({**ENV, name: ""})
