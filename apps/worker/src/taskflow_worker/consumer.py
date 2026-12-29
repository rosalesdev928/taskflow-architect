import logging
from collections.abc import Callable
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Event as Flag
from typing import NamedTuple

import pika
from pika.adapters.thread_safe_connection import Channel
from pika.exceptions import AMQPConnectionError, AMQPError
from pydantic import ValidationError

from .broker import DEAD_LETTER_QUEUE, QUEUE, ConfirmedPublisher, Topology, declare
from .events import Event, parse_event
from .handlers import Store, give_up, handle
from .store import StoreUnavailable

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 5
PREFETCH = 20
MAX_DELAY_SECONDS = 10.0


class Delivery(NamedTuple):
    tag: int
    properties: pika.BasicProperties
    body: bytes


class Stopping(Exception):
    """Shutdown was requested; the current message goes back to the queue."""


class Consumer:
    """Applies events to the store and settles each message exactly one way.

    - Handled: acknowledged.
    - Broken contract: dead letter queue, since it can never succeed.
    - Failure while handling: retry queue, and the dead letter queue after MAX_ATTEMPTS.
    - Database down: waits, because every other message would fail as well.
    """

    def __init__(
        self,
        parameters: pika.ConnectionParameters,
        topology: Topology,
        store: Store,
        stop: Flag,
        handler: Callable[[Event, Store], None] = handle,
        heartbeat_file: Path | None = None,
    ) -> None:
        self._parameters = parameters
        self._topology = topology
        self._store = store
        self._stop = stop
        self._handler = handler
        self._heartbeat_file = heartbeat_file
        self._delay = 1.0

    def run(self) -> None:
        while not self._stop.is_set():
            self._beat()
            try:
                self._consume()
            except Stopping:
                return
            except (AMQPError, OSError) as error:
                logger.warning(
                    "broker unavailable",
                    extra={"fields": {"reason": repr(error), "retryInSeconds": self._delay}},
                )
                self._stop.wait(self._delay)
                self._delay = min(self._delay * 2, MAX_DELAY_SECONDS)

    def _beat(self) -> None:
        """Shows that the loop is alive; container health checks watch the file's age."""
        if self._heartbeat_file is not None:
            self._heartbeat_file.touch()

    def _consume(self) -> None:
        # Heartbeats run on the connection's own thread, so slow work never cuts it.
        with pika.Connection(self._parameters) as connection:
            # Handled here and not in the callback, where pika would swallow errors.
            deliveries: SimpleQueue[Delivery] = SimpleQueue()
            cancelled = Flag()
            channel = connection.channel()
            declare(channel, self._topology)
            channel.basic_qos(prefetch_count=PREFETCH)
            channel.add_on_cancel_callback(lambda *_: cancelled.set())
            channel.basic_consume(
                QUEUE,
                lambda _channel, method, properties, body: deliveries.put(
                    Delivery(method.delivery_tag, properties, body)
                ),
            )
            publisher = ConfirmedPublisher(connection)
            self._delay = 1.0
            logger.info("waiting for events")
            # On return, closing the connection gives unsettled messages back to the queue.
            while not self._stop.is_set():
                self._beat()
                if cancelled.is_set() or not channel.is_open:
                    raise AMQPConnectionError("the consumer was cut off")
                try:
                    delivery = deliveries.get(timeout=0.5)
                except Empty:
                    continue
                self._process(channel, publisher, delivery)

    def _process(self, channel: Channel, publisher: ConfirmedPublisher, delivery: Delivery) -> None:
        tag, properties, body = delivery
        try:
            event = parse_event(body)
        except ValidationError as error:
            # Only the location and kind of each problem: the content may be private.
            problems = [f"{'.'.join(map(str, e['loc']))}: {e['type']}" for e in error.errors()]
            self._bury(channel, publisher, delivery, f"invalid message ({problems})")
            return

        attempt = previous_attempts(properties) + 1
        fields = {
            "eventId": event.event_id,
            "type": event.type,
            "correlationId": event.correlation_id,
            "attempt": attempt,
        }
        # More attempts than allowed means that handling it killed the worker.
        failure = "the worker stopped while handling it"
        if attempt <= MAX_ATTEMPTS:
            try:
                self._when_available(lambda: self._handler(event, self._store))
            except Stopping:
                raise
            except Exception as error:
                logger.exception("event failed", extra={"fields": fields})
                if attempt < MAX_ATTEMPTS:
                    channel.basic_reject(tag, requeue=False)
                    return
                failure = type(error).__name__
            else:
                channel.basic_ack(tag)
                logger.info("event handled", extra={"fields": fields})
                return

        try:
            self._when_available(lambda: give_up(event, self._store, failure))
        except Stopping:
            raise
        except Exception:
            logger.exception("could not record the failure", extra={"fields": fields})
        self._bury(channel, publisher, delivery, failure)

    def _when_available(self, work: Callable[[], None]) -> None:
        delay = 0.5
        while True:
            self._beat()
            try:
                return work()
            except StoreUnavailable as error:
                logger.warning(
                    "database unavailable",
                    extra={"fields": {"reason": str(error), "retryInSeconds": delay}},
                )
            if self._stop.wait(delay):
                raise Stopping
            delay = min(delay * 2, MAX_DELAY_SECONDS)

    def _bury(
        self, channel: Channel, publisher: ConfirmedPublisher, delivery: Delivery, reason: str
    ) -> None:
        # Confirmed before the ack, so the message is never lost in between.
        publisher.publish(
            DEAD_LETTER_QUEUE, delivery.body, delivery.properties, {"x-error": reason}
        )
        channel.basic_ack(delivery.tag)
        logger.error(
            "event moved to the dead letter queue",
            extra={"fields": {"eventId": delivery.properties.message_id, "reason": reason}},
        )


def previous_attempts(properties: pika.BasicProperties) -> int:
    """Counts the times the main queue dead-lettered this message, whatever the reason."""
    deaths = (properties.headers or {}).get("x-death") or []
    return sum(int(death["count"]) for death in deaths if death.get("queue") == QUEUE)
