import json
import ssl
from collections.abc import Mapping
from pathlib import Path
from queue import Empty, SimpleQueue
from typing import Any

import pika
from pika.adapters.thread_safe_connection import Channel
from pika.exceptions import AMQPError

from .config import Broker

QUEUE = "worker.events"
DEAD_LETTER_QUEUE = "worker.events.dlq"
CONFIRM_TIMEOUT_SECONDS = 10

type Topology = Mapping[str, Any]


def load_topology(contracts_dir: Path) -> Topology:
    """The API's relay declares the same file, so both sides always agree."""
    topology: Topology = json.loads((contracts_dir / "messaging.v1.json").read_text())
    return topology


def declare(channel: Channel, topology: Topology) -> None:
    exchange = topology["exchange"]["name"]
    channel.exchange_declare(exchange, topology["exchange"]["type"], durable=True)
    for queue in topology["queues"]:
        channel.queue_declare(queue["name"], durable=True, arguments=queue["arguments"])
    for binding in topology["bindings"]:
        channel.queue_bind(binding["queue"], exchange, binding["routingKey"])


def connection_parameters(broker: Broker) -> pika.ConnectionParameters:
    tls = pika.SSLOptions(ssl.create_default_context(), broker.host) if broker.tls else None
    return pika.ConnectionParameters(
        ssl_options=tls,
        host=broker.host,
        port=broker.port,
        credentials=pika.PlainCredentials(broker.user, broker.password),
        heartbeat=30,
        blocked_connection_timeout=60,
        socket_timeout=5,
    )


def trace_headers(properties: pika.BasicProperties) -> dict[str, Any]:
    """The W3C trace context that the message carries."""
    headers = properties.headers or {}
    return {"traceparent": headers["traceparent"]} if "traceparent" in headers else {}


class NotConfirmed(AMQPError):
    """The broker did not store the message, or never said so."""


class ConfirmedPublisher:
    """Publishes straight to a queue and returns once the broker has stored the message.

    It needs a channel of its own: confirms arrive on the channel's callback thread.
    """

    def __init__(self, connection: pika.Connection) -> None:
        self._outcomes: SimpleQueue[str] = SimpleQueue()
        self._channel = connection.channel()
        self._channel.add_on_return_callback(lambda *_: self._outcomes.put("returned"))
        self._channel.confirm_delivery(
            lambda frame: self._outcomes.put(type(frame.method).__name__)
        )

    def publish(
        self,
        queue: str,
        body: bytes,
        original: pika.BasicProperties,
        headers: dict[str, Any] | None = None,
    ) -> None:
        self._channel.basic_publish(
            exchange="",
            routing_key=queue,
            body=body,
            # Only the trace is kept: the other headers hold the count of past attempts.
            properties=pika.BasicProperties(
                message_id=original.message_id,
                correlation_id=original.correlation_id,
                type=original.type,
                content_type=original.content_type,
                delivery_mode=pika.DeliveryMode.Persistent,
                headers=trace_headers(original) | (headers or {}),
            ),
            mandatory=True,
        )
        try:
            outcome = self._outcomes.get(timeout=CONFIRM_TIMEOUT_SECONDS)
        except Empty:
            outcome = "timeout"
        if outcome != "Ack":
            raise NotConfirmed(f"publishing to {queue}: {outcome}")
