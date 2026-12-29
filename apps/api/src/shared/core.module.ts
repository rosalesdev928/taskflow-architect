import { setTimeout } from 'node:timers/promises';
import {
  type DynamicModule,
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type AppConfig, CONFIG } from '../config.js';
import { HealthController } from './http/health.controller.js';
import { createDb, DB, type Db } from './infrastructure/database.js';
import { RateLimiter } from './infrastructure/rate-limiter.js';
import { createRedis, REDIS, type Redis } from './infrastructure/redis.js';

const REDIS_STARTUP_WAIT_MS = 1_000;

@Global()
@Module({})
export class CoreModule implements OnApplicationShutdown {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  static forRoot(config: AppConfig): DynamicModule {
    const logger = new Logger('Core');
    return {
      module: CoreModule,
      controllers: [HealthController],
      providers: [
        { provide: CONFIG, useValue: config },
        {
          provide: DB,
          useFactory: () =>
            createDb(config.db, (error) => logger.error(`database: ${error.message}`)),
        },
        {
          provide: REDIS,
          useFactory: async () => {
            const client = createRedis(config.redis, (error) =>
              logger.warn(`redis: ${error.message}`),
            );
            // Wait briefly so the first requests share their limits, but never
            // block the start: the API also works without Redis.
            await Promise.race([
              client.connect().catch(() => undefined),
              setTimeout(REDIS_STARTUP_WAIT_MS),
            ]);
            return client;
          },
        },
        {
          provide: RateLimiter,
          inject: [REDIS],
          useFactory: (redis: Redis) =>
            new RateLimiter(redis, (error) =>
              logger.warn(
                `rate limiting in memory: ${error instanceof Error ? error.message : error}`,
              ),
            ),
        },
      ],
      exports: [CONFIG, DB, RateLimiter],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    this.redis.destroy();
    await this.db.destroy();
  }
}
