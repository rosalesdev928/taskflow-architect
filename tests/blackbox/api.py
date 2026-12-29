"""HTTP access to the system under test.

Every response received through `connect` is checked against the OpenAPI document and the
common error format, so the tests only assert what is specific to them.
"""

import os
import re
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from functools import cache
from typing import Any

import httpx
from jsonschema import Draft202012Validator, FormatChecker

BASE_URL = os.environ.get("BASE_URL", "http://localhost:8088").rstrip("/")
METHODS = {"get", "put", "post", "delete", "patch", "head", "options"}
READY_TIMEOUT_SECONDS = 60

type Json = dict[str, Any]


def wait_until_ready() -> None:
    url = f"{BASE_URL}/api/v1/health/ready"
    deadline = time.monotonic() + READY_TIMEOUT_SECONDS
    while True:
        try:
            response = httpx.get(url, timeout=5)
        except httpx.TransportError as error:
            problem = repr(error)
        else:
            if response.is_success:
                return
            problem = f"HTTP {response.status_code}"
        if time.monotonic() > deadline:
            message = f"{url} was not ready after {READY_TIMEOUT_SECONDS} s: {problem}"
            raise TimeoutError(message)
        time.sleep(0.5)


@cache
def spec() -> Json:
    document: Json = httpx.get(f"{BASE_URL}/api/docs-json").raise_for_status().json()
    return document


def operations() -> dict[tuple[str, str], Json]:
    return {
        (method, path): operation
        for path, item in spec()["paths"].items()
        for method, operation in item.items()
        if method in METHODS
    }


def documented_responses(method: str, path: str) -> Json:
    for (documented_method, template), operation in operations().items():
        pattern = re.sub(r"\{\w+\}", "[^/]+", template)
        if documented_method == method.lower() and re.fullmatch(pattern, path):
            responses: Json = operation["responses"]
            return responses
    return {}


def to_json_schema(node: Any) -> Any:  # noqa: ANN401
    """Translate OpenAPI 3.0 `nullable`, and reject properties that are not documented."""
    if isinstance(node, list):
        return [to_json_schema(item) for item in node]
    if not isinstance(node, dict):
        return node
    schema = {key: to_json_schema(value) for key, value in node.items() if key != "nullable"}
    if schema.get("type") == "object" and "properties" in schema:
        schema.setdefault("additionalProperties", False)
    return {"anyOf": [schema, {"type": "null"}]} if node.get("nullable") is True else schema


@cache
def component_schemas() -> Json:
    schemas: Json = to_json_schema(spec()["components"]["schemas"])
    return schemas


def check_response(response: httpx.Response) -> None:
    request = response.request
    response.read()
    if response.is_error:
        assert response.headers["content-type"].startswith("application/problem+json")
        problem = response.json()
        assert problem["status"] == response.status_code
        assert problem["title"]
        assert problem["detail"]
        assert problem["requestId"]
        assert problem["requestId"] == response.headers["x-request-id"]

    documented = documented_responses(request.method, request.url.path)
    documented_response: Json = (
        documented.get(str(response.status_code)) or documented.get("default") or {}
    )
    content: Json = documented_response.get("content", {})
    if content:
        media_type = response.headers["content-type"].partition(";")[0]
        assert media_type in content, f"{media_type} is not documented"
        schema = to_json_schema(content[media_type]["schema"])
        Draft202012Validator(
            {**schema, "components": {"schemas": component_schemas()}},
            format_checker=FormatChecker(),
        ).validate(response.json())


def connect() -> httpx.Client:
    return httpx.Client(
        base_url=f"{BASE_URL}/api/v1", timeout=15, event_hooks={"response": [check_response]}
    )


def register() -> Json:
    credentials = {"email": f"{uuid.uuid4().hex}@example.com", "password": uuid.uuid4().hex}
    with connect() as client:
        response = client.post("/auth/register", json=credentials)
    assert response.status_code == 201
    assert response.json()["email"] == credentials["email"]
    return credentials


@contextmanager
def sign_in(credentials: Json) -> Iterator[httpx.Client]:
    with connect() as client:
        response = client.post("/auth/login", json=credentials)
        assert response.status_code == 200
        client.headers["Authorization"] = f"Bearer {response.json()['accessToken']}"
        yield client


def create_task(user: httpx.Client, title: str = "Task") -> Json:
    response = user.post("/tasks", json={"title": title})
    assert response.status_code == 201
    task: Json = response.json()
    return task


def change_status(user: httpx.Client, task: Json, status: str) -> Json:
    response = user.patch(
        f"/tasks/{task['id']}/status", json={"version": task["version"], "status": status}
    )
    assert response.status_code == 200
    changed: Json = response.json()
    assert changed["status"] == status
    return changed
