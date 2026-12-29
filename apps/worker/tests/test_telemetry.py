import pika
import pytest

from taskflow_worker.broker import trace_headers
from taskflow_worker.handlers import EVENT_TYPES
from taskflow_worker.telemetry import start_telemetry

TRACEPARENT = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"


def test_only_the_trace_is_carried_over() -> None:
    headers = {"traceparent": TRACEPARENT, "x-death": [{"count": 5}]}
    assert trace_headers(pika.BasicProperties(headers=headers)) == {"traceparent": TRACEPARENT}
    assert trace_headers(pika.BasicProperties()) == {}


def test_metrics_are_labelled_only_with_known_types() -> None:
    assert "task.created" in EVENT_TYPES
    assert "report.requested" in EVENT_TYPES
    assert len(EVENT_TYPES) == 5


def test_telemetry_is_off_without_an_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_ENDPOINT", raising=False)
    monkeypatch.delenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", raising=False)
    start_telemetry()()
