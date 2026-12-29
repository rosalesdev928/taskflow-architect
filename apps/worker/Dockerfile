FROM ghcr.io/astral-sh/uv:0.14-python3.14-trixie-slim AS build
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY apps/worker/pyproject.toml apps/worker/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY apps/worker/src src
RUN uv sync --locked --no-dev --no-editable

FROM python:3.14-slim-trixie
RUN useradd --system --uid 10001 --no-create-home worker
COPY --from=build /app/.venv /app/.venv
COPY contracts /contracts
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 CONTRACTS_DIR=/contracts
USER worker
CMD ["python", "-m", "taskflow_worker"]
