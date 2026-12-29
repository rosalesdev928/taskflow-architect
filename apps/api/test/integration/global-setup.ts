import { fileURLToPath } from 'node:url';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import type { AppConfig, RelayConfig } from '../../src/config.js';
import { createDb } from '../../src/shared/infrastructure/database.js';
import { migrate } from '../../src/shared/infrastructure/migrations.js';

declare module 'vitest' {
  export interface ProvidedContext {
    db: AppConfig['db'];
    redis: AppConfig['redis'];
    rabbitmq: RelayConfig['rabbitmq'] & { containerId: string };
  }
}

const PASSWORD = 'test-only';
const initRoles = fileURLToPath(
  new URL('../../../../infra/postgres/init-roles.sh', import.meta.url),
);

export default async function setup(project: TestProject) {
  const [postgres, redis, rabbitmq] = await Promise.all([
    new GenericContainer('postgres:18.7-alpine')
      .withEnvironment({
        POSTGRES_DB: 'taskflow',
        POSTGRES_PASSWORD: PASSWORD,
        DB_MIGRATOR_PASSWORD: PASSWORD,
        DB_API_PASSWORD: PASSWORD,
        DB_WORKER_PASSWORD: PASSWORD,
      })
      .withCopyFilesToContainer([
        { source: initRoles, target: '/docker-entrypoint-initdb.d/10-roles.sh', mode: 0o755 },
      ])
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/ready to accept connections/, 2))
      .start(),
    new GenericContainer('redis:8.12.2-alpine')
      .withCommand(['redis-server', '--requirepass', PASSWORD])
      .withExposedPorts(6379)
      .start(),
    new GenericContainer('rabbitmq:4.4.2-management-alpine')
      .withEnvironment({ RABBITMQ_DEFAULT_USER: 'taskflow', RABBITMQ_DEFAULT_PASS: PASSWORD })
      .withExposedPorts(5672)
      .withWaitStrategy(Wait.forLogMessage(/Server startup complete/))
      .start(),
  ]);

  const db = {
    host: postgres.getHost(),
    port: postgres.getMappedPort(5432),
    database: 'taskflow',
    user: 'taskflow_api',
    password: PASSWORD,
  };
  const migrator = createDb({ ...db, user: 'taskflow_migrator' }, console.error);
  await migrate(migrator);
  await migrator.destroy();

  project.provide('db', db);
  project.provide('redis', {
    host: redis.getHost(),
    port: redis.getMappedPort(6379),
    password: PASSWORD,
    tls: false,
  });
  project.provide('rabbitmq', {
    host: rabbitmq.getHost(),
    port: rabbitmq.getMappedPort(5672),
    user: 'taskflow',
    password: PASSWORD,
    tls: false,
    containerId: rabbitmq.getId(),
  });
  return () => Promise.all([postgres.stop(), redis.stop(), rabbitmq.stop()]).then(() => undefined);
}
