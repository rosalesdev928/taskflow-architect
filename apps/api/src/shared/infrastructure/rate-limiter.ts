import type { Redis } from './redis.js';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

// Atomic, so a counter can never be left without an expiry.
const HIT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {hits, redis.call('PTTL', KEYS[1])}
`;
const REDIS_TIMEOUT_MS = 250;
const MAX_LOCAL_KEYS = 10_000;

/** Fixed window counter shared through Redis, or kept per process while Redis is down. */
export class RateLimiter {
  private readonly local = new Map<string, { hits: number; resetsAt: number }>();

  constructor(
    private readonly redis: Redis,
    private readonly onFallback: (error: unknown) => void,
  ) {}

  async hit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const [hits, remainingMs] = await this.hitRedis(key, windowMs).catch((error: unknown) => {
      this.onFallback(error);
      return this.hitLocal(key, windowMs);
    });
    return {
      allowed: hits <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  private async hitRedis(key: string, windowMs: number): Promise<[number, number]> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Redis timed out')), REDIS_TIMEOUT_MS);
    });
    try {
      const reply = await Promise.race([
        this.redis.eval(HIT_SCRIPT, { keys: [`rate:${key}`], arguments: [String(windowMs)] }),
        timeout,
      ]);
      const [hits, ttl] = reply as unknown as [number, number];
      return [Number(hits), Number(ttl)];
    } finally {
      clearTimeout(timer);
    }
  }

  private hitLocal(key: string, windowMs: number): [number, number] {
    const now = Date.now();
    if (this.local.size >= MAX_LOCAL_KEYS && !this.local.has(key)) {
      // Bounded memory at a constant cost: the oldest counter makes room.
      const [oldest] = this.local.keys();
      if (oldest !== undefined) this.local.delete(oldest);
    }
    let entry = this.local.get(key);
    if (!entry || entry.resetsAt <= now) {
      entry = { hits: 0, resetsAt: now + windowMs };
      this.local.delete(key);
    }
    entry.hits += 1;
    this.local.set(key, entry);
    return [entry.hits, entry.resetsAt - now];
  }
}
