import type { EventEnvelope } from '../../shared/application/events.js';

export interface OutboxMessage {
  payload: EventEnvelope;
  /** W3C trace context, so the trace continues in the consumer. */
  traceparent: string | null;
}

export interface EventPublisher {
  /** Resolves only when the broker has stored every event in a queue. */
  publish(messages: OutboxMessage[]): Promise<void>;
}

export interface OutboxQueue {
  /**
   * Hands the oldest unpublished events to `publish` and marks them once it
   * resolves. Returns how many there were. Several relays can run at once.
   */
  drain(limit: number, publish: EventPublisher['publish']): Promise<number>;
  /** What is still waiting: the main sign that delivery is failing. */
  backlog(): Promise<{ count: number; oldestAgeSeconds: number }>;
  deletePublishedBefore(date: Date): Promise<void>;
}
