import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export type AuthenticatedRequest = FastifyRequest & { userId?: string };

export const IS_PUBLIC = 'isPublic';
/** Routes need an access token unless they are marked with this. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const RATE_LIMIT = 'rateLimit';
export type RateLimitPolicy = 'auth' | 'default' | 'report' | 'none';
export const RateLimit = (policy: RateLimitPolicy) => SetMetadata(RATE_LIMIT, policy);

export const UserId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const { userId } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!userId) throw new Error('@UserId() used on a public route');
  return userId;
});
