import logging
from collections.abc import Callable
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Event as Flag
from time import perf_counter
from typing import NamedTuple

import pika
from opentelemetry import metrics, propagate, trace
from pika.adapters.thread_safe_connection import Channel
from pika.adapters.utils.connection_workflow import AMQPConnectorException
from pika.exceptions import AMQPConnectionError, AMQPError
from pydantic import ValidationError

from .broker import DEAD_LETTER_QUEUE, QUEUE, ConfirmedPublisher, Topology, declare, trace_headers
from .events import Event, parse_event
from .handlers import EVENT_TYPES, Store, give_up, handle
from .store import StoreUnavailable

logger = logging.getLogger(__name__)

tracer = trace.get_tracer(__name__)
# Its count also gives the number of events by outcome.
duration = metrics.get_meter(__name__).create_histogram(
    "event.process.duration",
    unit="s",
    explicit_bucket_boundaries_advisory=[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 5, 30],
)

MAX_ATTEMPTS = 5
PREFETCH = 20
# Each lost connection gives the unsettled messages back. After 20 times RabbitMQ would drop
# them from the queue by itself, and they would never come back from the retry queue.
MAX_REDELIVERIES = 5
INITIAL_DELAY_SECONDS = 1.0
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
        self._delay = INITIAL_DELAY_SECONDS

    def run(self) -> None:
        while not self._stop.is_set():
            self._beat()
            try:
                self._consume()
            except Stopping:
                return
            except (AMQPError, AMQPConnectorException, OSError) as error:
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
            self._delay = INITIAL_DELAY_SECONDS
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
                self._observe(channel, publisher, delivery)

    def _observe(self, channel: Channel, publisher: ConfirmedPublisher, delivery: Delivery) -> None:
        # Continues the trace of the request that caused the event.
        origin = propagate.extract(trace_headers(delivery.properties))
        # Only known types, or a strange message could create endless metric series.
        declared = str(delivery.properties.type)
        kind = declared if declared in EVENT_TYPES else "unknown"
        started = perf_counter()
        with tracer.start_as_current_span(
            f"process {kind}", context=origin, kind=trace.SpanKind.CONSUMER
        ) as span:
            outcome = self._process(channel, publisher, delivery)
            span.set_attribute("event.outcome", outcome)
            if outcome != "handled":
                span.set_status(trace.StatusCode.ERROR)
        duration.record(perf_counter() - started, {"type": kind, "outcome": outcome})

    def _process(self, channel: Channel, publisher: ConfirmedPublisher, delivery: Delivery) -> str:
        tag, properties, body = delivery
        try:
            event = parse_event(body)
        except ValidationError as error:
            # Only the location and kind of each problem: the content may be private.
            problems = [f"{'.'.join(map(str, e['loc']))}: {e['type']}" for e in error.errors()]
            self._bury(channel, publisher, delivery, f"invalid message ({problems})")
            return "dead_lettered"

        attempt = previous_attempts(properties) + 1
        fields = {
            "eventId": event.event_id,
            "type": event.type,
            "correlationId": event.correlation_id,
            "attempt": attempt,
        }
        if attempt <= MAX_ATTEMPTS and redeliveries(properties) >= MAX_REDELIVERIES:
            logger.warning("event given back too many times", extra={"fields": fields})
            channel.basic_reject(tag, requeue=False)
            return "retried"

        # More attempts than allowed means that handling it kept killing the worker.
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
                    return "retried"
                failure = type(error).__name__
            else:
                channel.basic_ack(tag)
                logger.info("event handled", extra={"fields": fields})
                return "handled"

        try:
            self._when_available(lambda: give_up(event, self._store, failure))
        except Stopping:
            raise
        except Exception:
            logger.exception("could not record the failure", extra={"fields": fields})
        self._bury(channel, publisher, delivery, failure)
        return "dead_lettered"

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


def redeliveries(properties: pika.BasicProperties) -> int:
    """Counts the times the message went back to the queue since it last entered it."""
    return int((properties.headers or {}).get("x-delivery-count") or 0)
