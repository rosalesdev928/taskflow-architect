FROM ghcr.io/astral-sh/uv:0.14-python3.14-trixie-slim AS build
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY apps/worker/pyproject.toml apps/worker/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY apps/worker/src src
RUN uv sync --locked --no-dev --no-editable

FROM python:3.14-slim-trixie
# Security updates newer than the base image, and no package manager at run time.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* \
  && pip uninstall --yes --root-user-action=ignore pip \
  && useradd --system --uid 10001 --no-create-home worker
# Certificates of Amazon RDS, used only when PGSSLMODE asks for verification.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds.pem
COPY --from=build /app/.venv /app/.venv
COPY contracts /contracts
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 CONTRACTS_DIR=/contracts
USER worker
CMD ["python", "-m", "taskflow_worker"]
