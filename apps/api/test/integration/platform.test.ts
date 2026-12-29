import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDb } from '../../src/shared/infrastructure/database.js';
import { migrate } from '../../src/shared/infrastructure/migrations.js';
import { client, ORIGIN, startApp } from './helpers.js';

const CLOSED_PORT = 1;
let app: NestFastifyApplication;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.close());

const attempt = (target: NestFastifyApplication, remoteAddress: string, headers = {}) =>
  target.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress,
    headers,
    payload: { email: `${randomUUID()}@example.com`, password: 'whatever' },
  });
const statuses = async (responses: ReturnType<typeof attempt>[]) =>
  (await Promise.all(responses)).map((response) => response.statusCode).sort();

describe('rate limiting', () => {
  const rateLimit = {
    windowSeconds: 60,
    auth: 3,
    default: 10_000,
    report: 10_000,
    account: 10_000,
    accountWindowSeconds: 60,
  };

  it('shares the counter between instances and separates clients', async () => {
    const [one, two] = await Promise.all([startApp({ rateLimit }), startApp({ rateLimit })]);
    const calls = [one, two, one, two, one].map((target) => attempt(target, '10.0.0.1'));
    expect(await statuses(calls)).toEqual([401, 401, 401, 429, 429]);
    const blocked = await attempt(two, '10.0.0.1');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await attempt(one, '10.0.0.2')).statusCode).toBe(401);
    await Promise.all([one.close(), two.close()]);
  });

  it('only believes X-Forwarded-For from trusted proxies', async () => {
    const trusted = await startApp({ rateLimit, trustedProxies: ['10.9.0.0/16'] });
    const spoof = (address: string) =>
      [1, 2, 3, 4].map((i) => attempt(trusted, address, { 'x-forwarded-for': `203.0.113.${i}` }));
    expect(await statuses(spoof('10.9.0.1'))).toEqual([401, 401, 401, 401]);
    expect(await statuses(spoof('10.8.0.1'))).toEqual([401, 401, 401, 429]);
    await trusted.close();
  });

  it('counts a whole IPv6 /64 as one client', async () => {
    const limited = await startApp({ rateLimit });
    const calls = [1, 2, 3, 4].map((i) => attempt(limited, `2001:db8::${i}`));
    expect(await statuses(calls)).toEqual([401, 401, 401, 429]);
    expect((await attempt(limited, '2001:db8:0:1::1')).statusCode).toBe(401);
    await limited.close();
  });

  it('limits attempts on one account from any address', async () => {
    const limited = await startApp({ rateLimit: { ...rateLimit, account: 3 } });
    const email = `${randomUUID()}@example.com`;
    const login = (i: number, address: string) =>
      limited.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: `10.1.0.${i}`,
        payload: { email: address, password: 'whatever' },
      });
    const calls = [1, 2, 3, 4].map((i) => login(i, i % 2 ? email : email.toUpperCase()));
    expect(await statuses(calls)).toEqual([401, 401, 401, 429]);
    expect((await login(5, `${randomUUID()}@example.com`)).statusCode).toBe(401);
    await limited.close();
  });

  it('keeps limiting in memory while Redis is down', async () => {
    const degraded = await startApp({
      rateLimit,
      redis: { ...inject('redis'), port: CLOSED_PORT },
    });
    const calls = [1, 2, 3, 4].map(() => attempt(degraded, '10.0.0.3'));
    expect(await statuses(calls)).toEqual([401, 401, 401, 429]);
    await degraded.close();
  });
});

describe('http', () => {
  it('requires a token by default', async () => {
    expect((await client(app)('GET', '/tasks')).status).toBe(401);
    expect((await client(app, 'garbage')('GET', '/tasks')).status).toBe(401);
  });

  it('uses problem documents for framework errors', async () => {
    const missing = await client(app)('GET', '/nope');
    expect(missing).toMatchObject({ status: 404, body: { title: 'Not Found', status: 404 } });

    const send = (payload: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'content-type': 'application/json' },
        payload,
      });
    const malformed = await send('{"email":');
    const oversized = await send(JSON.stringify({ email: 'x'.repeat(70_000) }));
    expect([malformed.statusCode, oversized.statusCode]).toEqual([400, 413]);
    expect(malformed.headers['content-type']).toContain('application/problem+json');
  });

  it('echoes a safe request id and replaces an unsafe one', async () => {
    const send = (id: string) =>
      client(app)('GET', '/health/live', undefined, { 'x-request-id': id });
    expect((await send('abc-123')).headers['x-request-id']).toBe('abc-123');
    expect((await send('bad id{}')).headers['x-request-id']).not.toContain('bad');
  });

  it('sends security headers and allows only known origins', async () => {
    const from = (origin: string) => client(app)('GET', '/health/live', undefined, { origin });
    const { headers } = await from(ORIGIN);
    expect(headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect((await from('http://evil.test')).headers).not.toHaveProperty(
      'access-control-allow-origin',
    );
  });

  it('publishes the OpenAPI document', async () => {
    const response = await app.inject({ url: '/api/docs-json' });
    const { paths, components } = response.json();
    expect(Object.keys(paths)).toContain('/api/v1/tasks/{id}/status');
    expect(components.schemas.CreateTaskDto.required).toEqual(['title']);
  });
});

describe('health', () => {
  it('is ready with the database and not without it', async () => {
    expect((await client(app)('GET', '/health/ready')).status).toBe(200);
    const broken = await startApp({ db: { ...inject('db'), port: CLOSED_PORT } });
    expect((await client(broken)('GET', '/health/live')).status).toBe(200);
    expect((await client(broken)('GET', '/health/ready')).status).toBe(503);
    const failure = await client(broken)('POST', '/auth/login', {
      email: 'a@example.com',
      password: 'whatever',
    });
    expect(failure).toMatchObject({ status: 500, body: { detail: 'Unexpected error' } });
    await broken.close();
  });
});

describe('migrations', () => {
  it('are repeatable and out of reach for the API role', async () => {
    const migrator = createDb({ ...inject('db'), user: 'taskflow_migrator' }, console.error);
    expect(await migrate(migrator)).toEqual([]);
    await migrator.destroy();
    const api = createDb(inject('db'), console.error);
    await expect(sql`SELECT * FROM app.kysely_migration`.execute(api)).rejects.toThrow(
      'permission',
    );
    await api.destroy();
  });
});
