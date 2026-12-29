from threading import Event, Thread
from unittest.mock import Mock

import pika
import pytest
from pika.adapters.utils.connection_workflow import AMQPConnectionWorkflowFailed

from taskflow_worker import consumer


def test_a_failed_handshake_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    """For example, a certificate that is not valid yet: the worker must wait, not stop."""
    stop = Event()
    attempts = Mock(side_effect=AMQPConnectionWorkflowFailed([OSError("handshake")]))
    monkeypatch.setattr(pika, "Connection", attempts)
    monkeypatch.setattr(consumer, "INITIAL_DELAY_SECONDS", 0.01)
    worker = consumer.Consumer(pika.ConnectionParameters(), {}, Mock(), stop)
    thread = Thread(target=worker.run, daemon=True)
    thread.start()
    while attempts.call_count < 3 and thread.is_alive():
        thread.join(0.01)
    stop.set()
    thread.join(5)
    assert attempts.call_count >= 3
