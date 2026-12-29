import { writeFileSync } from 'node:fs';
import { metrics } from '@opentelemetry/api';
import { pino } from 'pino';
import { loadRelayConfig } from './config.js';
import { runRelay } from './outbox/application/run-relay.js';
import { AmqpEventPublisher } from './outbox/infrastructure/amqp-event-publisher.js';
import { KyselyOutboxQueue } from './outbox/infrastructure/kysely-outbox-queue.js';
import { createDb } from './shared/infrastructure/database.js';
import { stopTelemetry } from './telemetry.js';

const config = loadRelayConfig(process.env);
const logger = pino({ name: 'outbox-relay', level: config.logLevel });
const db = createDb(config.db, (err) => logger.error({ err }, 'database connection lost'));
const queue = new KyselyOutboxQueue(db);
const publisher = new AmqpEventPublisher(config.rabbitmq);
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());

const meter = metrics.getMeter('outbox-relay');
const published = meter.createCounter('outbox.published');
const pending = meter.createObservableGauge('outbox.pending');
const oldestAge = meter.createObservableGauge('outbox.oldest.age', { unit: 's' });
meter.addBatchObservableCallback(
  async (result) => {
    const { count, oldestAgeSeconds } = await queue.backlog();
    result.observe(pending, count);
    result.observe(oldestAge, oldestAgeSeconds);
  },
  [pending, oldestAge],
);

logger.info('relay started');
await runRelay({
  queue,
  publisher,
  pollMs: config.pollMs,
  signal: stop.signal,
  onPass: () => config.heartbeatFile && writeFileSync(config.heartbeatFile, ''),
  onPublished: (count) => {
    published.add(count);
    logger.info({ count }, 'events published');
  },
  onError: (err, retryInMs) => logger.warn({ err, retryInMs }, 'events kept in the outbox'),
});
await publisher.close();
await stopTelemetry(); // Before the database closes: the last metrics read it.
await db.destroy();
logger.info('relay stopped');
