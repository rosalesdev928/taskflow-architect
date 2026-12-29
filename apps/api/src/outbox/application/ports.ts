import type { EventEnvelope } from '../../shared/application/events.js';

export interface EventPublisher {
  /** Resolves only when the broker has stored every event in a queue. */
  publish(events: EventEnvelope[]): Promise<void>;
}

export interface OutboxQueue {
  /**
   * Hands the oldest unpublished events to `publish` and marks them once it
   * resolves. Returns how many there were. Several relays can run at once.
   */
  drain(limit: number, publish: EventPublisher['publish']): Promise<number>;
  deletePublishedBefore(date: Date): Promise<void>;
}
