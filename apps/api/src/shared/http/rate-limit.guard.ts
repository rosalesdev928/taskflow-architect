import { isIPv6 } from 'node:net';
import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply } from 'fastify';
import { type AppConfig, CONFIG } from '../../config.js';
import { RateLimiter } from '../infrastructure/rate-limiter.js';
import { type AuthenticatedRequest, RATE_LIMIT, type RateLimitPolicy } from './decorators.js';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policy =
      this.reflector.getAllAndOverride<RateLimitPolicy | undefined>(RATE_LIMIT, [
        context.getHandler(),
        context.getClass(),
      ]) ?? 'default';
    if (policy === 'none') return true;

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const { windowSeconds, [policy]: limit } = this.config.rateLimit;
    // Runs after AuthGuard: known users are counted by id, everyone else by address.
    const key = `${policy}:${request.userId ?? clientAddress(request.ip)}`;
    const reply = http.getResponse<FastifyReply>();
    await enforceRateLimit(this.limiter, reply, key, limit, windowSeconds);
    return true;
  }
}

export async function enforceRateLimit(
  limiter: RateLimiter,
  reply: FastifyReply,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const { allowed, retryAfterSeconds } = await limiter.hit(key, limit, windowSeconds * 1000);
  if (allowed) return;
  reply.header('retry-after', String(retryAfterSeconds));
  throw new HttpException('Too many requests; try again later', 429);
}

/** One IPv6 customer usually owns a whole /64, so its addresses count as one. */
export function clientAddress(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return mapped;
  if (!isIPv6(ip)) return ip;
  const [left = '', right] = ip.split('::');
  const head = left.split(':').filter(Boolean);
  const tail = right?.split(':').filter(Boolean) ?? [];
  const zeros = Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0');
  const network = [...head, ...zeros, ...tail].slice(0, 4);
  return `${network.map((group) => Number.parseInt(group, 16).toString(16)).join(':')}::/64`;
}
