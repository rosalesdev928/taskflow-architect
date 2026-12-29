import { createHash, randomBytes } from 'node:crypto';

export const newRefreshToken = (): string => randomBytes(32).toString('base64url');

// The token has 256 random bits, so a fast hash is enough to store it.
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');
