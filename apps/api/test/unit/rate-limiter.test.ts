import { expect, it, vi } from 'vitest';
import { RateLimiter } from '../../src/shared/infrastructure/rate-limiter.js';
import type { Redis } from '../../src/shared/infrastructure/redis.js';

const unavailable = { eval: () => Promise.reject(new Error('down')) } as unknown as Redis;
const limiter = () => new RateLimiter(unavailable, () => undefined);

it('counts in memory without Redis and starts over after the window', async () => {
  vi.useFakeTimers();
  const limits = limiter();
  expect((await limits.hit('a', 1, 1_000)).allowed).toBe(true);
  expect(await limits.hit('a', 1, 1_000)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  vi.advanceTimersByTime(1_000);
  expect((await limits.hit('a', 1, 1_000)).allowed).toBe(true);
  vi.useRealTimers();
});

it('forgets only the oldest counters when memory is full', async () => {
  const limits = limiter();
  for (let i = 0; i <= 10_000; i++) await limits.hit(`key-${i}`, 1, 60_000);
  expect((await limits.hit('key-10000', 1, 60_000)).allowed).toBe(false);
  expect((await limits.hit('key-0', 1, 60_000)).allowed).toBe(true);
});
