import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

const env = {
  POSTGRES_DB: 'taskflow',
  DB_API_PASSWORD: 'db',
  REDIS_PASSWORD: 'redis',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    expect(loadConfig(env)).toMatchObject({
      cookieSecure: true,
      trustedProxies: [],
      webOrigins: [],
    });
  });

  it('splits lists', () => {
    const { webOrigins } = loadConfig({ ...env, WEB_ORIGINS: 'http://a.test, http://b.test,' });
    expect(webOrigins).toEqual(['http://a.test', 'http://b.test']);
  });

  it.each([
    ['a missing secret', { JWT_SECRET: undefined }, 'Missing environment variable JWT_SECRET'],
    ['a short secret', { JWT_SECRET: 'short' }, 'at least 32'],
    [
      'the example secret in production',
      { NODE_ENV: 'production', JWT_SECRET: 'change-me-with-at-least-32-characters' },
      'example value',
    ],
    ['a malformed number', { API_PORT: '80a' }, 'API_PORT must be a positive integer'],
  ])('rejects %s', (_case, overrides, message) => {
    expect(() => loadConfig({ ...env, ...overrides })).toThrow(message);
  });
});
