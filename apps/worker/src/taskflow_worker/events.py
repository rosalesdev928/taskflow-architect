"""Models of contracts/events.v1.schema.json."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter
from pydantic.alias_generators import to_camel


class _Message(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid", frozen=True, strict=True)


class TaskSnapshot(_Message):
    task_id: UUID
    user_id: UUID
    version: int = Field(ge=1)
    created_at: AwareDatetime
    completed_at: AwareDatetime | None
    deleted_at: AwareDatetime | None


class OpenTask(TaskSnapshot):
    completed_at: None
    deleted_at: None


class CompletedTask(TaskSnapshot):
    completed_at: AwareDatetime
    deleted_at: None


class DeletedTask(TaskSnapshot):
    deleted_at: AwareDatetime


class ReportRequest(_Message):
    report_id: UUID
    user_id: UUID


class _Envelope(_Message):
    event_id: UUID
    schema_version: Literal[1]
    occurred_at: AwareDatetime
    correlation_id: str = Field(min_length=1, max_length=128)


class TaskOpened(_Envelope):
    type: Literal["task.created", "task.reopened"]
    data: OpenTask


class TaskCompleted(_Envelope):
    type: Literal["task.completed"]
    data: CompletedTask


class TaskDeleted(_Envelope):
    type: Literal["task.deleted"]
    data: DeletedTask


class ReportRequested(_Envelope):
    type: Literal["report.requested"]
    data: ReportRequest


type TaskChanged = TaskOpened | TaskCompleted | TaskDeleted
type Event = TaskChanged | ReportRequested

_adapter: TypeAdapter[Event] = TypeAdapter(
    Annotated[
        TaskOpened | TaskCompleted | TaskDeleted | ReportRequested, Field(discriminator="type")
    ]
)


def parse_event(body: bytes) -> Event:
    """Raises pydantic.ValidationError when the message breaks the contract."""
    return _adapter.validate_json(body)
