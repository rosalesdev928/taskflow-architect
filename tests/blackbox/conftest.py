from collections.abc import Callable, Iterator
from contextlib import ExitStack

import httpx
import pytest

import api


def pytest_sessionstart() -> None:
    # Before collection, because some tests are generated from the OpenAPI document.
    try:
        api.wait_until_ready()
    except TimeoutError as error:
        pytest.exit(str(error), returncode=1)


@pytest.fixture
def new_user() -> Iterator[Callable[[], httpx.Client]]:
    with ExitStack() as sessions:
        yield lambda: sessions.enter_context(api.sign_in(api.register()))


@pytest.fixture
def user(new_user: Callable[[], httpx.Client]) -> httpx.Client:
    return new_user()


@pytest.fixture
def anonymous() -> Iterator[httpx.Client]:
    with api.connect() as client:
        yield client
