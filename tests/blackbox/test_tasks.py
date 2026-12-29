import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest

from api import Json, change_status, create_task


def get_page(user: httpx.Client, **params: str | int) -> tuple[list[Json], str | None]:
    response = user.get("/tasks", params=params)
    assert response.status_code == 200
    page = response.json()
    return page["items"], page["nextCursor"]


def test_pages_have_no_gaps_or_repeats(user: httpx.Client) -> None:
    # Created in parallel so that several tasks share their creation time.
    with ThreadPoolExecutor(10) as pool:
        created = {task["id"] for task in pool.map(lambda _: create_task(user), range(25))}

    assert len(get_page(user)[0]) == 20
    items, cursor = get_page(user, limit=5)
    pages = 1
    while cursor:
        page, cursor = get_page(user, limit=5, cursor=cursor)
        items += page
        pages += 1

    assert pages == 5
    assert len(items) == 25
    assert {task["id"] for task in items} == created
    dates = [task["createdAt"] for task in items]
    assert dates == sorted(dates, reverse=True)


def test_pages_are_stable_while_tasks_change(user: httpx.Client) -> None:
    expected = [create_task(user, str(number))["id"] for number in range(9)][::-1]
    page, cursor = get_page(user, limit=2)
    seen = [task["id"] for task in page]
    while cursor:
        create_task(user, "created while reading")
        assert user.delete(f"/tasks/{seen[-1]}").status_code == 204
        page, cursor = get_page(user, limit=2, cursor=cursor)
        seen += [task["id"] for task in page]
    assert seen == expected


def test_status_filter_applies_to_every_page(user: httpx.Client) -> None:
    tasks = [create_task(user) for _ in range(6)]
    completed = [change_status(user, task, "completed")["id"] for task in tasks[::2]]
    first, cursor = get_page(user, status="completed", limit=2)
    assert cursor
    second, cursor = get_page(user, status="completed", limit=2, cursor=cursor)
    assert cursor is None
    assert [task["id"] for task in first + second] == completed[::-1]


def test_lists_cursors_and_keys_are_private(new_user: Callable[[], httpx.Client]) -> None:
    owner, stranger = new_user(), new_user()
    key = {"Idempotency-Key": str(uuid.uuid4())}
    create_task(owner)
    original = owner.post("/tasks", json={"title": "Mine"}, headers=key).json()
    _, cursor = get_page(owner, limit=1)
    assert cursor

    assert get_page(stranger) == ([], None)
    assert get_page(stranger, cursor=cursor) == ([], None)
    other = stranger.post("/tasks", json={"title": "Theirs"}, headers=key)
    assert other.status_code == 201
    assert other.json()["id"] != original["id"]


def test_completed_tasks_can_only_be_reopened(user: httpx.Client) -> None:
    task = change_status(user, create_task(user), "completed")
    for status in ("in_progress", "completed"):
        response = user.patch(
            f"/tasks/{task['id']}/status", json={"version": task["version"], "status": status}
        )
        assert response.status_code == 409
    assert user.get(f"/tasks/{task['id']}").json() == task
    change_status(user, task, "pending")


def test_parallel_edits_have_one_winner(user: httpx.Client) -> None:
    task = create_task(user)
    url = f"/tasks/{task['id']}"
    with ThreadPoolExecutor(10) as pool:
        responses = list(
            pool.map(
                lambda number: user.patch(url, json={"version": 1, "title": f"Edit {number}"}),
                range(10),
            )
        )
    assert sorted(response.status_code for response in responses) == [200] + [409] * 9
    winner = next(response for response in responses if response.is_success)
    assert user.get(url).json() == winner.json()

    stale = {"version": task["version"], "status": "completed"}
    assert user.patch(f"{url}/status", json=stale).status_code == 409


def test_parallel_creates_with_the_same_key_make_one_task(user: httpx.Client) -> None:
    key = {"Idempotency-Key": str(uuid.uuid4())}
    with ThreadPoolExecutor(10) as pool:
        responses = list(
            pool.map(lambda _: user.post("/tasks", json={"title": "Once"}, headers=key), range(10))
        )
    assert sorted(response.status_code for response in responses) == [200] * 9 + [201]
    assert len({response.json()["id"] for response in responses}) == 1

    different = user.post("/tasks", json={"title": "Twice"}, headers=key)
    assert different.status_code == 422
    assert [task["title"] for task in get_page(user)[0]] == ["Once"]


@pytest.mark.parametrize(
    ("fields", "valid"),
    [
        ({"title": ""}, False),
        ({"title": "a"}, True),
        ({"title": "a" * 200}, True),
        ({"title": "a" * 201}, False),
        ({"title": "a", "description": ""}, True),
        ({"title": "a", "description": "a" * 2000}, True),
        ({"title": "a", "description": "a" * 2001}, False),
        ({"title": 1}, False),
    ],
    ids=lambda value: repr(value)[:40] if isinstance(value, dict) else None,
)
def test_task_limits(user: httpx.Client, fields: Json, *, valid: bool) -> None:
    task = create_task(user)
    created = user.post("/tasks", json=fields)
    edited = user.patch(f"/tasks/{task['id']}", json={"version": task["version"], **fields})
    assert (created.status_code, edited.status_code) == ((201, 200) if valid else (400, 400))
    if valid:
        assert fields.items() <= created.json().items()
        assert fields.items() <= edited.json().items()


def test_required_fields_and_enums(user: httpx.Client) -> None:
    url = f"/tasks/{create_task(user)['id']}"
    assert user.post("/tasks", json={}).status_code == 400
    assert user.patch(url, json={"title": "No version"}).status_code == 400
    assert user.patch(url, json={"version": 0, "title": "Too low"}).status_code == 400
    assert user.patch(f"{url}/status", json={"version": 1}).status_code == 400
    unknown = {"version": 1, "status": "archived"}
    assert user.patch(f"{url}/status", json=unknown).status_code == 400


@pytest.mark.parametrize(
    ("query", "status"),
    [
        ("limit=0", 400),
        ("limit=1", 200),
        ("limit=100", 200),
        ("limit=101", 400),
        ("limit=many", 400),
        ("status=archived", 400),
        ("cursor=invalid", 400),
    ],
)
def test_list_parameters(user: httpx.Client, query: str, status: int) -> None:
    assert user.get(f"/tasks?{query}").status_code == status
