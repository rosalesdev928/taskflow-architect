export interface AppConfig {
  port: number;
  logLevel: string;
  db: { host: string; port: number; database: string; user: string; password: string };
  redis: { host: string; port: number; password: string; tls: boolean };
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  webOrigins: string[];
  cookieSecure: boolean;
  /** Addresses or CIDR ranges allowed to set X-Forwarded-For. */
  trustedProxies: string[];
  rateLimit: {
    windowSeconds: number;
    auth: number;
    default: number;
    /** Reports per user: each one makes the worker read all their tasks. */
    report: number;
    /** Login attempts per email, from any address. */
    account: number;
    accountWindowSeconds: number;
  };
}

export interface RelayConfig {
  logLevel: string;
  db: AppConfig['db'];
  rabbitmq: { host: string; port: number; user: string; password: string; tls: boolean };
  pollMs: number;
  /** Touched while the relay is alive; container health checks watch its age. */
  heartbeatFile: string | undefined;
}

export const CONFIG = Symbol('AppConfig');

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env): AppConfig {
  const jwtSecret = required(env, 'JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must have at least 32 characters');
  if (jwtSecret.startsWith('change-me')) {
    throw new Error('JWT_SECRET still has the example value');
  }
  const webOrigins = list(env.WEB_ORIGINS);
  const cookieSecure = env.COOKIE_SECURE !== 'false';
  if (!cookieSecure && !(webOrigins.length > 0 && webOrigins.every(isLocal))) {
    throw new Error('COOKIE_SECURE=false is only allowed when every WEB_ORIGINS is localhost');
  }
  return {
    port: integer(env, 'API_PORT', 3001),
    logLevel: env.LOG_LEVEL || 'info',
    db: loadDbConfig(env, 'taskflow_api', 'DB_API_PASSWORD'),
    redis: {
      host: env.REDIS_HOST || 'localhost',
      port: integer(env, 'REDIS_PORT', 6379),
      password: required(env, 'REDIS_PASSWORD'),
      tls: env.REDIS_TLS === 'true',
    },
    jwtSecret,
    accessTokenTtlSeconds: integer(env, 'ACCESS_TOKEN_TTL_SECONDS', 15 * 60),
    refreshTokenTtlSeconds: integer(env, 'REFRESH_TOKEN_TTL_SECONDS', 7 * 24 * 60 * 60),
    webOrigins,
    cookieSecure,
    trustedProxies: list(env.TRUSTED_PROXIES),
    rateLimit: {
      windowSeconds: integer(env, 'RATE_LIMIT_WINDOW_SECONDS', 60),
      auth: integer(env, 'RATE_LIMIT_AUTH', 10),
      default: integer(env, 'RATE_LIMIT_DEFAULT', 300),
      report: integer(env, 'RATE_LIMIT_REPORT', 10),
      account: integer(env, 'RATE_LIMIT_ACCOUNT', 20),
      accountWindowSeconds: integer(env, 'RATE_LIMIT_ACCOUNT_WINDOW_SECONDS', 15 * 60),
    },
  };
}

export function loadRelayConfig(env: Env): RelayConfig {
  return {
    logLevel: env.LOG_LEVEL || 'info',
    db: loadDbConfig(env, 'taskflow_api', 'DB_API_PASSWORD'),
    rabbitmq: {
      host: env.RABBITMQ_HOST || 'localhost',
      port: integer(env, 'RABBITMQ_PORT', 5672),
      user: required(env, 'RABBITMQ_USER'),
      password: required(env, 'RABBITMQ_PASSWORD'),
      tls: env.RABBITMQ_TLS === 'true',
    },
    pollMs: integer(env, 'OUTBOX_POLL_MS', 500),
    heartbeatFile: env.HEARTBEAT_FILE,
  };
}

/** PostgreSQL reads the standard PGSSLMODE by itself. */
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

const isLocal = (origin: string): boolean =>
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
