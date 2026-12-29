import { randomBytes, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { InjectOptions } from 'fastify';
import { inject } from 'vitest';
import { createApp } from '../../src/app.js';
import type { AppConfig } from '../../src/config.js';

export const PASSWORD = 'correct horse battery';
export const ORIGIN = 'http://web.test';
const jwtSecret = randomBytes(32).toString('hex');

export async function startApp(
  overrides: Partial<AppConfig> = {},
): Promise<NestFastifyApplication> {
  const app = await createApp({
    port: 0,
    logLevel: 'silent',
    db: inject('db'),
    redis: inject('redis'),
    jwtSecret,
    accessTokenTtlSeconds: 60,
    refreshTokenTtlSeconds: 60,
    webOrigins: [ORIGIN],
    cookieSecure: true,
    trustedProxies: [],
    rateLimit: {
      windowSeconds: 60,
      auth: 10_000,
      default: 10_000,
      report: 10_000,
      account: 10_000,
      accountWindowSeconds: 60,
    },
    ...overrides,
  });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

type Method = NonNullable<InjectOptions['method']>;

export function client(app: NestFastifyApplication, accessToken?: string) {
  return async (method: Method, path: string, payload?: object, headers: object = {}) => {
    const response = await app.inject({
      method,
      url: `/api/v1${path}`,
      ...(payload && { payload }),
      headers: { ...(accessToken && { authorization: `Bearer ${accessToken}` }), ...headers },
    });
    return {
      status: response.statusCode,
      headers: response.headers,
      cookies: response.cookies as { name: string; value: string }[],
      body: response.body ? JSON.parse(response.body) : undefined,
    };
  };
}

export async function signUp(app: NestFastifyApplication) {
  const credentials = { email: `${randomUUID()}@example.com`, password: PASSWORD };
  const anonymous = client(app);
  await anonymous('POST', '/auth/register', credentials);
  const login = await anonymous('POST', '/auth/login', credentials);
  return {
    credentials,
    request: client(app, login.body.accessToken),
    refreshToken: login.cookies[0]?.value ?? '',
  };
}
