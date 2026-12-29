import logging
import signal
from threading import Event

from .broker import connection_parameters, load_topology
from .config import load_config
from .consumer import Consumer
from .log import configure_logging
from .store import PostgresStore
from .telemetry import start_telemetry


def main() -> None:
    config = load_config()
    configure_logging(config.log_level)
    stop_telemetry = start_telemetry()
    stop = Event()
    for name in (signal.SIGINT, signal.SIGTERM):
        signal.signal(name, lambda *_: stop.set())

    store = PostgresStore(config.database)
    topology = load_topology(config.contracts_dir)
    Consumer(
        connection_parameters(config.broker),
        topology,
        store,
        stop,
        heartbeat_file=config.heartbeat_file,
    ).run()
    store.close()
    stop_telemetry()
    logging.getLogger(__name__).info("worker stopped")


if __name__ == "__main__":
    main()
