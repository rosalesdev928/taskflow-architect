import base64
import json
import time
from concurrent.futures import ThreadPoolExecutor
from http.cookies import SimpleCookie

import httpx
import pytest

from api import Json, connect, register, sign_in


def refresh(token: str) -> httpx.Response:
    with connect() as client:
        return client.post("/auth/refresh", headers={"Cookie": f"refresh_token={token}"})


def encode(part: Json) -> str:
    return base64.urlsafe_b64encode(json.dumps(part).encode()).decode().rstrip("=")


def decode(part: str) -> Json:
    decoded: Json = json.loads(base64.urlsafe_b64decode(part + "=="))
    return decoded


def test_login_failures_do_not_reveal_whether_the_email_exists(anonymous: httpx.Client) -> None:
    credentials = register()
    wrong_password = anonymous.post("/auth/login", json=credentials | {"password": "not the one"})
    unknown_email = anonymous.post(
        "/auth/login", json=credentials | {"email": f"x{credentials['email']}"}
    )
    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json()["detail"] == unknown_email.json()["detail"]


def test_parallel_registrations_create_one_account(anonymous: httpx.Client) -> None:
    credentials = {"email": register()["email"].replace("@", "+new@"), "password": "long enough"}
    with ThreadPoolExecutor(5) as pool:
        responses = pool.map(lambda _: anonymous.post("/auth/register", json=credentials), range(5))
        assert sorted(response.status_code for response in responses) == [201, 409, 409, 409, 409]


def test_session_tokens(anonymous: httpx.Client) -> None:
    response = anonymous.post("/auth/login", json=register())
    assert response.headers["cache-control"] == "no-store"

    claims = decode(response.json()["accessToken"].split(".")[1])
    assert response.json()["expiresIn"] == claims["exp"] - claims["iat"]
    assert 0 < response.json()["expiresIn"] <= 3600

    cookie = SimpleCookie(response.headers["set-cookie"])["refresh_token"]
    assert cookie["httponly"]
    assert cookie["samesite"] == "Strict"
    assert cookie["path"] == "/api/v1/auth"
    assert cookie["domain"] == ""


@pytest.mark.parametrize("attack", ["no scheme", "no signature", "alg none", "other user"])
def test_forged_access_tokens_are_rejected(
    user: httpx.Client, anonymous: httpx.Client, attack: str
) -> None:
    token = user.headers["Authorization"].removeprefix("Bearer ")
    header, claims, signature = token.split(".")
    other_subject = encode(decode(claims) | {"sub": "00000000-0000-4000-8000-000000000000"})
    authorization = {
        "no scheme": token,
        "no signature": f"Bearer {header}.{claims}.",
        "alg none": f"Bearer {encode({'alg': 'none'})}.{claims}.",
        "other user": f"Bearer {header}.{other_subject}.{signature}",
    }[attack]
    response = anonymous.get("/tasks", headers={"Authorization": authorization})
    assert response.status_code == 401


def test_parallel_refreshes_rotate_once_and_keep_the_session(user: httpx.Client) -> None:
    old = user.cookies["refresh_token"]
    with ThreadPoolExecutor(8) as pool:
        responses = list(pool.map(refresh, [old] * 8))
    assert sorted(response.status_code for response in responses) == [200] + [409] * 7

    winner = next(response for response in responses if response.is_success)
    current = winner.cookies["refresh_token"]
    assert current != old
    authorization = {"Authorization": f"Bearer {winner.json()['accessToken']}"}
    assert user.get("/tasks", headers=authorization).status_code == 200
    assert refresh(current).status_code == 200


@pytest.mark.slow
def test_late_reuse_of_a_refresh_token_revokes_only_that_session() -> None:
    credentials = register()
    with sign_in(credentials) as stolen, sign_in(credentials) as other:
        old = stolen.cookies["refresh_token"]
        assert stolen.post("/auth/refresh").status_code == 200
        time.sleep(11)
        assert refresh(old).status_code == 401
        assert stolen.post("/auth/refresh").status_code == 401
        assert other.post("/auth/refresh").status_code == 200
