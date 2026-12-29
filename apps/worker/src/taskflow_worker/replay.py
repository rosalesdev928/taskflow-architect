"""Sends messages from the dead letter queue back to the worker.

python -m taskflow_worker.replay --dry-run
python -m taskflow_worker.replay --limit 50
"""

import argparse
from collections.abc import Sequence

import pika

from .broker import (
    DEAD_LETTER_QUEUE,
    QUEUE,
    ConfirmedPublisher,
    Topology,
    connection_parameters,
    declare,
    load_topology,
)
from .config import load_config


def replay(
    parameters: pika.ConnectionParameters, topology: Topology, limit: int, dry_run: bool
) -> int:
    with pika.Connection(parameters) as connection:
        channel = connection.channel()
        declare(channel, topology)
        publisher = ConfirmedPublisher(connection)
        waiting = channel.queue_declare(DEAD_LETTER_QUEUE, passive=True).method.message_count or 0
        # Bounded by the initial count: a message that fails again must not loop forever.
        count = 0
        for _ in range(min(limit, waiting)):
            method, properties, body = channel.basic_get(DEAD_LETTER_QUEUE)
            if method is None:
                break
            count += 1
            reason = (properties.headers or {}).get("x-error")
            print(f"{properties.message_id} {properties.type}: {reason}")
            # In a dry run it stays unacknowledged and returns to the queue on close.
            if not dry_run:
                publisher.publish(QUEUE, body, properties)
                channel.basic_ack(method.delivery_tag)
        return count


def main(arguments: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="taskflow_worker.replay")
    parser.add_argument("--limit", type=int, default=100)
    parser.add_argument("--dry-run", action="store_true", help="only list the messages")
    options = parser.parse_args(arguments)
    config = load_config()
    count = replay(
        connection_parameters(config.broker),
        load_topology(config.contracts_dir),
        options.limit,
        options.dry_run,
    )
    print(f"{count} message(s) {'found' if options.dry_run else 'replayed'}")


if __name__ == "__main__":
    main()
