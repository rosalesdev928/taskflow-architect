# Black-box tests

They know the API only through its OpenAPI document and its HTTP behaviour, and need a
running system with rate limits high enough for a test run.

```sh
BASE_URL=http://localhost:8088 uv run pytest   # add -m "not slow" to skip the real-time wait
uv run ruff check && uv run ruff format --check && uv run mypy .
```

A test marked `xfail` is a known difference between the API and what it promises. The marks
are strict: fixing the API makes the test fail until its mark is removed.
