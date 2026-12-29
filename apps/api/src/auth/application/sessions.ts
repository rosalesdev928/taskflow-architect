import type { Clock } from '../../shared/application/clock.js';
import { AppError } from '../../shared/domain/app-error.js';
import type {
  AccessTokens,
  PasswordHasher,
  RefreshSessionRepository,
  UserRepository,
} from './ports.js';
import { hashRefreshToken, newRefreshToken } from './refresh-token.js';

export interface SessionTokens {
  accessToken: string;
  expiresInSeconds: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export class Login {
  private decoyHash: Promise<string> | undefined;

  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: RefreshSessionRepository,
    private readonly accessTokens: AccessTokens,
    private readonly refreshTtlSeconds: number,
    private readonly now: Clock,
  ) {}

  async execute(email: string, password: string): Promise<SessionTokens> {
    const user = await this.users.findByEmail(email);
    // Unknown emails also pay for a verification, so timing does not reveal them.
    this.decoyHash ??= this.hasher.hash(newRefreshToken());
    const matches = await this.hasher.verify(
      user?.passwordHash ?? (await this.decoyHash),
      password,
    );
    if (!user || !matches) throw new AppError('unauthorized', 'Wrong email or password');

    const refreshToken = newRefreshToken();
    const now = this.now();
    const expiresAt = new Date(now.getTime() + this.refreshTtlSeconds * 1000);
    await this.sessions.start({ userId: user.id, expiresAt }, hashRefreshToken(refreshToken), now);
    const access = await this.accessTokens.issue(user.id);
    return {
      accessToken: access.token,
      expiresInSeconds: access.expiresInSeconds,
      refreshToken,
      refreshExpiresAt: expiresAt,
    };
  }
}

export class RefreshAccess {
  constructor(
    private readonly sessions: RefreshSessionRepository,
    private readonly accessTokens: AccessTokens,
    private readonly now: Clock,
  ) {}

  async execute(token: string): Promise<SessionTokens> {
    const refreshToken = newRefreshToken();
    const session = await this.sessions.rotate(
      hashRefreshToken(token),
      hashRefreshToken(refreshToken),
      this.now(),
    );
    if (session === 'superseded') {
      throw new AppError('conflict', 'The session was just refreshed; retry with the new cookie');
    }
    if (!session) throw new AppError('unauthorized', 'The session is no longer valid');
    const access = await this.accessTokens.issue(session.userId);
    return {
      accessToken: access.token,
      expiresInSeconds: access.expiresInSeconds,
      refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }
}

export class Logout {
  constructor(
    private readonly sessions: RefreshSessionRepository,
    private readonly now: Clock,
  ) {}

  execute(token: string): Promise<void> {
    return this.sessions.revokeFamily(hashRefreshToken(token), this.now());
  }
}
