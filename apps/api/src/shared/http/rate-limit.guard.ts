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
    const key = `${policy}:${request.userId ?? request.ip}`;
    const { allowed, retryAfterSeconds } = await this.limiter.hit(key, limit, windowSeconds * 1000);
    if (allowed) return true;
    http.getResponse<FastifyReply>().header('retry-after', String(retryAfterSeconds));
    throw new HttpException('Too many requests; try again later', 429);
  }
}
