import { createClient } from 'redis';
import type { AppConfig } from '../../config.js';

export type Redis = ReturnType<typeof createRedis>;
export const REDIS = Symbol('Redis');

export function createRedis(config: AppConfig['redis'], onError: (error: Error) => void) {
  const client = createClient({
    socket: {
      host: config.host,
      port: config.port,
      connectTimeout: 2_000,
      ...(config.tls && { tls: true }),
    },
    password: config.password,
    // Fail at once while disconnected instead of holding requests in memory.
    disableOfflineQueue: true,
  });
  client.on('error', onError);
  return client;
}
