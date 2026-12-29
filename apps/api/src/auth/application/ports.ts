export interface User {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

export interface UserRepository {
  /** False when the email is already registered. */
  insert(user: User): Promise<boolean>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

export interface AccessTokens {
  issue(userId: string): Promise<{ token: string; expiresInSeconds: number }>;
  /** Returns the user id, or null when the token is not valid. */
  verify(token: string): Promise<string | null>;
}

export interface RefreshSession {
  userId: string;
  expiresAt: Date;
}

export interface RefreshSessionRepository {
  /** Opens a new family and drops the user's expired sessions. */
  start(session: RefreshSession, tokenHash: string, now: Date): Promise<void>;
  /**
   * Swaps a token for the next one of the same family, keeping its expiry.
   * Returns null when it is unknown, expired or revoked, and 'superseded' when it
   * was rotated moments ago: another tab, or a retry after a lost response. Any
   * later reuse means the token leaked, so the whole family is revoked.
   */
  rotate(
    tokenHash: string,
    nextTokenHash: string,
    now: Date,
  ): Promise<RefreshSession | 'superseded' | null>;
  revokeFamily(tokenHash: string, now: Date): Promise<void>;
}

export const ACCESS_TOKENS = Symbol('AccessTokens');
