import { writeFileSync } from 'node:fs';
import { pino } from 'pino';
import { loadRelayConfig } from './config.js';
import { runRelay } from './outbox/application/run-relay.js';
import { AmqpEventPublisher } from './outbox/infrastructure/amqp-event-publisher.js';
import { KyselyOutboxQueue } from './outbox/infrastructure/kysely-outbox-queue.js';
import { createDb } from './shared/infrastructure/database.js';

const config = loadRelayConfig(process.env);
const logger = pino({ name: 'outbox-relay', level: config.logLevel });
const db = createDb(config.db, (err) => logger.error({ err }, 'database connection lost'));
const publisher = new AmqpEventPublisher(config.rabbitmq);
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());

logger.info('relay started');
await runRelay({
  queue: new KyselyOutboxQueue(db),
  publisher,
  pollMs: config.pollMs,
  signal: stop.signal,
  onPass: () => config.heartbeatFile && writeFileSync(config.heartbeatFile, ''),
  onPublished: (count) => logger.info({ count }, 'events published'),
  onError: (err, retryInMs) => logger.warn({ err, retryInMs }, 'events kept in the outbox'),
});
await publisher.close();
await db.destroy();
logger.info('relay stopped');
