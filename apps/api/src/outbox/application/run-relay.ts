import { setTimeout } from 'node:timers/promises';
import type { EventPublisher, OutboxQueue } from './ports.js';

const BATCH_SIZE = 100;
const MAX_BACKOFF_MS = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export interface RelayOptions {
  queue: OutboxQueue;
  publisher: EventPublisher;
  pollMs: number;
  signal: AbortSignal;
  /** Called on every pass, to show that the loop is alive. */
  onPass: () => void;
  onPublished: (count: number) => void;
  onError: (error: unknown, retryInMs: number) => void;
}

/** Moves events from the outbox to the broker until the signal aborts. */
export async function runRelay(options: RelayOptions): Promise<void> {
  const { queue, publisher, pollMs, signal } = options;
  let failures = 0;
  let nextCleanup = 0;
  while (!signal.aborted) {
    options.onPass();
    let waitMs = pollMs;
    try {
      const count = await queue.drain(BATCH_SIZE, (messages) => publisher.publish(messages));
      failures = 0;
      if (count > 0) options.onPublished(count);
      if (count === BATCH_SIZE) continue;
      if (Date.now() >= nextCleanup) {
        nextCleanup = Date.now() + CLEANUP_INTERVAL_MS;
        await queue.deletePublishedBefore(new Date(Date.now() - RETENTION_MS));
      }
    } catch (error) {
      waitMs = Math.min(pollMs * 2 ** ++failures, MAX_BACKOFF_MS);
      options.onError(error, waitMs);
    }
    await setTimeout(waitMs, undefined, { signal }).catch(() => undefined);
  }
}
