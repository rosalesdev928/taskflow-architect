import time
from datetime import datetime

import httpx
import pytest

from api import Json, change_status, connect, create_task, register, sign_in

REPORT_TIMEOUT_SECONDS = 15


def wait_for_metrics(user: httpx.Client, expected: Json) -> None:
    """Request reports until one is up to date: they may miss the latest changes."""
    metrics = None
    deadline = time.monotonic() + REPORT_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        requested = user.post("/reports")
        assert requested.status_code == 202
        report = requested.json()
        while report["status"] == "pending" and time.monotonic() < deadline:
            time.sleep(0.05)
            report = user.get(str(user.base_url.join(requested.headers["location"]))).json()
        assert report["status"] == "completed"
        assert report["generatedAt"] is not None
        metrics = report["metrics"]
        if metrics == expected:
            return
        time.sleep(0.1)
    pytest.fail(f"No report reached {expected}; the last one had {metrics}")


def resolution_seconds(task: Json) -> float:
    completed, created = (datetime.fromisoformat(task[key]) for key in ("completedAt", "createdAt"))
    return (completed - created).total_seconds()


def test_from_registration_to_logout() -> None:
    with sign_in(register()) as user:
        wait_for_metrics(user, {"pending": 0, "completed": 0, "avgResolutionSeconds": None})

        first, second, third = (create_task(user, title) for title in ("one", "two", "three"))
        assert first["status"] == "pending"
        assert first["completedAt"] is None
        edited = user.patch(
            f"/tasks/{first['id']}",
            json={"version": first["version"], "title": "uno", "description": "edited"},
        ).json()
        assert (edited["title"], edited["description"]) == ("uno", "edited")
        assert user.get(f"/tasks/{first['id']}").json() == edited
        started = change_status(user, third, "in_progress")
        wait_for_metrics(user, {"pending": 3, "completed": 0, "avgResolutionSeconds": None})

        first = change_status(user, edited, "completed")
        wait_for_metrics(
            user,
            {
                "pending": 2,
                "completed": 1,
                "avgResolutionSeconds": pytest.approx(resolution_seconds(first), abs=0.002),
            },
        )
        third = change_status(user, started, "completed")
        average = (resolution_seconds(first) + resolution_seconds(third)) / 2
        wait_for_metrics(
            user,
            {
                "pending": 1,
                "completed": 2,
                "avgResolutionSeconds": pytest.approx(average, abs=0.002),
            },
        )

        reopened = change_status(user, first, "pending")
        assert reopened["completedAt"] is None
        assert user.delete(f"/tasks/{second['id']}").status_code == 204
        assert user.get(f"/tasks/{second['id']}").status_code == 404
        wait_for_metrics(
            user,
            {
                "pending": 1,
                "completed": 1,
                "avgResolutionSeconds": pytest.approx(resolution_seconds(third), abs=0.002),
            },
        )
        assert user.delete(f"/tasks/{third['id']}").status_code == 204
        wait_for_metrics(user, {"pending": 1, "completed": 0, "avgResolutionSeconds": None})

        token = user.cookies["refresh_token"]
        assert user.post("/auth/logout").status_code == 204
        assert "refresh_token" not in user.cookies

    with connect() as anonymous:
        response = anonymous.post("/auth/refresh", headers={"Cookie": f"refresh_token={token}"})
    assert response.status_code == 401
