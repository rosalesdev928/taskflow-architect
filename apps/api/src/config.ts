export interface AppConfig {
  port: number;
  logLevel: string;
  db: { host: string; port: number; database: string; user: string; password: string };
  redis: { host: string; port: number; password: string };
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  webOrigins: string[];
  cookieSecure: boolean;
  /** Addresses or CIDR ranges allowed to set X-Forwarded-For. */
  trustedProxies: string[];
  rateLimit: { windowSeconds: number; auth: number; default: number };
}

export const CONFIG = Symbol('AppConfig');

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env): AppConfig {
  const jwtSecret = required(env, 'JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must have at least 32 characters');
  if (env.NODE_ENV === 'production' && jwtSecret.startsWith('change-me')) {
    throw new Error('JWT_SECRET still has the example value');
  }
  return {
    port: integer(env, 'API_PORT', 3001),
    logLevel: env.LOG_LEVEL || 'info',
    db: loadDbConfig(env, 'taskflow_api', 'DB_API_PASSWORD'),
    redis: {
      host: env.REDIS_HOST || 'localhost',
      port: integer(env, 'REDIS_PORT', 6379),
      password: required(env, 'REDIS_PASSWORD'),
    },
    jwtSecret,
    accessTokenTtlSeconds: integer(env, 'ACCESS_TOKEN_TTL_SECONDS', 15 * 60),
    refreshTokenTtlSeconds: integer(env, 'REFRESH_TOKEN_TTL_SECONDS', 7 * 24 * 60 * 60),
    webOrigins: list(env.WEB_ORIGINS),
    cookieSecure: env.COOKIE_SECURE !== 'false',
    trustedProxies: list(env.TRUSTED_PROXIES),
    rateLimit: {
      windowSeconds: integer(env, 'RATE_LIMIT_WINDOW_SECONDS', 60),
      auth: integer(env, 'RATE_LIMIT_AUTH', 10),
      default: integer(env, 'RATE_LIMIT_DEFAULT', 300),
    },
  };
}

export function loadDbConfig(env: Env, user: string, passwordVariable: string): AppConfig['db'] {
  return {
    host: env.POSTGRES_HOST || 'localhost',
    port: integer(env, 'POSTGRES_PORT', 5432),
    database: required(env, 'POSTGRES_DB'),
    user,
    password: required(env, passwordVariable),
  };
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function integer(env: Env, name: string, fallback: number): number {
  const value = env[name];
  if (!value) return fallback;
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${name} must be a positive integer`);
  return Number(value);
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
