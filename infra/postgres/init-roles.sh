#!/bin/sh
# Runs once: with an empty data volume in Compose, as a one-off task in AWS. One schema and one login role per service.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v migrator_password="$DB_MIGRATOR_PASSWORD" \
  -v api_password="$DB_API_PASSWORD" \
  -v worker_password="$DB_WORKER_PASSWORD" <<'SQL'
CREATE ROLE taskflow_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE taskflow_api LOGIN PASSWORD :'api_password';
CREATE ROLE taskflow_worker LOGIN PASSWORD :'worker_password';

-- Managed databases have no superuser: the administrator must join the role to act for it.
GRANT taskflow_migrator TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;

CREATE SCHEMA app AUTHORIZATION taskflow_migrator;
CREATE SCHEMA analytics AUTHORIZATION taskflow_migrator;

-- The API reads analytics.reports; that single grant ships with the table's migration.
GRANT USAGE ON SCHEMA app, analytics TO taskflow_api;
GRANT USAGE ON SCHEMA analytics TO taskflow_worker;

ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA app
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_api;
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA app
  GRANT USAGE ON SEQUENCES TO taskflow_api;
ALTER DEFAULT PRIVILEGES FOR ROLE taskflow_migrator IN SCHEMA analytics
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO taskflow_worker;
SQL
