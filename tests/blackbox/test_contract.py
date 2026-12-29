"""Rules that hold for the whole API, generated from the OpenAPI document where possible."""

import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from jsonschema import Draft202012Validator, ValidationError

from api import BASE_URL, Json, documented_responses, operations

# What each public operation answers to a request without credentials or body. Any other
# operation, including those added in the future, must answer 401.
PUBLIC = {
    ("get", "/api/v1/health/live"): 200,
    ("get", "/api/v1/health/ready"): 200,
    ("post", "/api/v1/auth/register"): 400,
    ("post", "/api/v1/auth/login"): 400,
    ("post", "/api/v1/auth/logout"): 204,
}

# Valid bodies, so that only the ownership check can reject the request.
BODIES: dict[tuple[str, str], Json] = {
    ("post", "/api/v1/tasks"): {"title": "Private"},
    ("patch", "/api/v1/tasks/{id}"): {"version": 1, "title": "Hijacked"},
    ("patch", "/api/v1/tasks/{id}/status"): {"version": 1, "status": "completed"},
}

PARAMETERS = [
    pytest.param(
        parameter["schema"],
        id=f"{method} {path} {parameter['name']}",
        marks=pytest.mark.xfail(
            raises=ValidationError, reason="limit is a number but is documented as an object"
        )
        if (path, parameter["name"]) == ("/api/v1/tasks", "limit")
        else (),
    )
    for (method, path), operation in operations().items()
    for parameter in operation["parameters"]
    if "default" in parameter["schema"]
]


def with_id(path: str, identifier: str) -> str:
    return BASE_URL + path.replace("{id}", identifier)


@pytest.mark.parametrize(("method", "path"), operations())
def test_access_without_credentials(anonymous: httpx.Client, method: str, path: str) -> None:
    response = anonymous.request(method, with_id(path, str(uuid.uuid4())))
    assert response.status_code == PUBLIC.get((method, path), 401)


@pytest.mark.parametrize(("method", "path"), [key for key in operations() if "{id}" in key[1]])
def test_other_users_resources_look_missing(
    new_user: Callable[[], httpx.Client], method: str, path: str
) -> None:
    owner, stranger = new_user(), new_user()
    collection = path.partition("/{id}")[0]
    created = owner.post(BASE_URL + collection, json=BODIES.get(("post", collection)))
    assert created.is_success
    resource = created.json()

    body = BODIES.get((method, path))
    foreign = stranger.request(method, with_id(path, resource["id"]), json=body)
    missing = stranger.request(method, with_id(path, str(uuid.uuid4())), json=body)
    assert foreign.status_code == missing.status_code == 404
    assert foreign.json()["detail"] == missing.json()["detail"]

    untouched = owner.get(f"{BASE_URL}{collection}/{resource['id']}")
    assert untouched.status_code == 200
    assert untouched.json().get("version") == resource.get("version")


def email_of_length(length: int) -> str:
    """Build an email that is only invalid if it is too long; `length` must be 231 to 292."""
    domain = ".".join(["d" * 63] * 3)
    return f"{uuid.uuid4().hex}@{domain}.{'d' * (length - 229)}.com"


@pytest.mark.parametrize(
    ("email_length", "password_length", "status"),
    [(254, 10, 201), (255, 10, 400), (254, 9, 400), (254, 128, 201), (254, 129, 400)],
)
def test_registration_limits(
    anonymous: httpx.Client, email_length: int, password_length: int, status: int
) -> None:
    fields = {"email": email_of_length(email_length), "password": "a" * password_length}
    assert len(fields["email"]) == email_length
    assert anonymous.post("/auth/register", json=fields).status_code == status


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/api/v1/tasks"),
        ("get", "/api/v1/tasks/{id}"),
        *(
            pytest.param(
                *case,
                marks=pytest.mark.xfail(raises=AssertionError, reason="400 is not documented"),
            )
            for case in (
                ("post", "/api/v1/auth/register"),
                ("post", "/api/v1/auth/login"),
                ("get", "/api/v1/reports/{id}"),
            )
        ),
    ],
)
def test_validation_errors_are_documented(user: httpx.Client, method: str, path: str) -> None:
    response = user.request(method, with_id(path, "not-a-uuid"))
    assert response.status_code == 400
    assert "400" in documented_responses(method, response.request.url.path)


@pytest.mark.parametrize("schema", PARAMETERS)
def test_parameter_defaults_match_their_schema(schema: dict[str, Any]) -> None:
    Draft202012Validator(schema).validate(schema["default"])


PROXY_ERROR = pytest.mark.xfail(
    raises=AssertionError, reason="the proxy answers with its own HTML page"
)


@pytest.mark.parametrize(
    ("path", "content", "status"),
    [
        pytest.param("/tasks", b"{", 400, id="malformed JSON"),
        pytest.param("/unknown", b"{}", 404, id="unknown route"),
        pytest.param("/tasks", b" " * 100_000, 413, id="body too large", marks=PROXY_ERROR),
        pytest.param("/tasks/%00", b"{}", 400, id="malformed URL", marks=PROXY_ERROR),
    ],
)
def test_errors_outside_the_handlers_keep_the_format(
    user: httpx.Client, path: str, content: bytes, status: int
) -> None:
    response = user.post(path, content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == status


@pytest.mark.parametrize("path", ["/", "/api/v1/health/live", "/api/v1/tasks"])
def test_security_headers(path: str) -> None:
    response = httpx.get(BASE_URL + path, headers={"Origin": "https://other.example"})
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "default-src 'self'" in response.headers["content-security-policy"]
    assert "frame-ancestors" in response.headers["content-security-policy"]
    assert "x-powered-by" not in response.headers
    assert "access-control-allow-origin" not in response.headers
