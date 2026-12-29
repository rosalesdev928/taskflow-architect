import json
from typing import Any, get_args

import pytest
from pydantic import ValidationError

from taskflow_worker.config import REPO_CONTRACTS
from taskflow_worker.events import parse_event
from taskflow_worker.handlers import HANDLERS

EXAMPLES = json.loads((REPO_CONTRACTS / "examples.v1.json").read_text())
SCHEMA = json.loads((REPO_CONTRACTS / "events.v1.schema.json").read_text())


def named(examples: list[dict[str, Any]]) -> list[Any]:
    return [pytest.param(json.dumps(e["event"]).encode(), id=e["name"]) for e in examples]


@pytest.mark.parametrize("body", named(EXAMPLES["valid"]))
def test_accepts_what_the_contract_accepts(body: bytes) -> None:
    assert parse_event(body).type == json.loads(body)["type"]


@pytest.mark.parametrize("body", [*named(EXAMPLES["invalid"]), b"not json", b"", b"[]", b"\xff"])
def test_rejects_what_the_contract_rejects(body: bytes) -> None:
    with pytest.raises(ValidationError):
        parse_event(body)


def test_every_event_type_of_the_contract_has_a_handler() -> None:
    handled = [
        name for event in HANDLERS for name in get_args(event.model_fields["type"].annotation)
    ]
    assert sorted(handled) == sorted(SCHEMA["properties"]["type"]["enum"])
