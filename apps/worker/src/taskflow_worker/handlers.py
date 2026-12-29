"""One handler per kind of event. Supporting a new one means adding it to HANDLERS."""

from collections.abc import Callable, Mapping
from typing import Any, Protocol
from uuid import UUID

from .events import (
    Event,
    ReportRequested,
    TaskChanged,
    TaskCompleted,
    TaskDeleted,
    TaskOpened,
    TaskSnapshot,
)


class Store(Protocol):
    def save_task(self, task: TaskSnapshot) -> None: ...
    def save_report(self, report_id: UUID, user_id: UUID) -> None: ...
    def fail_report(self, report_id: UUID, user_id: UUID, reason: str) -> None: ...


def record_task(event: TaskChanged, store: Store) -> None:
    store.save_task(event.data)


def build_report(event: ReportRequested, store: Store) -> None:
    store.save_report(event.data.report_id, event.data.user_id)


HANDLERS: Mapping[type[Event], Callable[[Any, Store], None]] = {
    TaskOpened: record_task,
    TaskCompleted: record_task,
    TaskDeleted: record_task,
    ReportRequested: build_report,
}


def handle(event: Event, store: Store) -> None:
    HANDLERS[type(event)](event, store)


def give_up(event: Event, store: Store, reason: str) -> None:
    """Leaves a visible result for work that will not be tried again."""
    if isinstance(event, ReportRequested):
        store.fail_report(event.data.report_id, event.data.user_id, reason)
