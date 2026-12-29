import { Module } from '@nestjs/common';
import { type AppConfig, CONFIG } from '../config.js';
import { DB, type Db } from '../shared/infrastructure/database.js';
import { GetUser } from './application/get-user.js';
import { ACCESS_TOKENS, type AccessTokens } from './application/ports.js';
import { RegisterUser } from './application/register-user.js';
import { Login, Logout, RefreshAccess } from './application/sessions.js';
import { AuthController } from './http/auth.controller.js';
import { UsersController } from './http/users.controller.js';
import { Argon2Hasher } from './infrastructure/argon2-hasher.js';
import { JwtAccessTokens } from './infrastructure/jwt-access-tokens.js';
import { KyselyRefreshSessionRepository } from './infrastructure/kysely-refresh-session.repository.js';
import { KyselyUserRepository } from './infrastructure/kysely-user.repository.js';

const now = () => new Date();

@Module({
  controllers: [AuthController, UsersController],
  providers: [
    {
      provide: ACCESS_TOKENS,
      inject: [CONFIG],
      useFactory: (config: AppConfig) =>
        new JwtAccessTokens(config.jwtSecret, config.accessTokenTtlSeconds),
    },
    {
      provide: GetUser,
      inject: [DB],
      useFactory: (db: Db) => new GetUser(new KyselyUserRepository(db)),
    },
    {
      provide: RegisterUser,
      inject: [DB],
      useFactory: (db: Db) =>
        new RegisterUser(new KyselyUserRepository(db), new Argon2Hasher(), now),
    },
    {
      provide: Login,
      inject: [DB, ACCESS_TOKENS, CONFIG],
      useFactory: (db: Db, tokens: AccessTokens, config: AppConfig) =>
        new Login(
          new KyselyUserRepository(db),
          new Argon2Hasher(),
          new KyselyRefreshSessionRepository(db),
          tokens,
          config.refreshTokenTtlSeconds,
          now,
        ),
    },
    {
      provide: RefreshAccess,
      inject: [DB, ACCESS_TOKENS],
      useFactory: (db: Db, tokens: AccessTokens) =>
        new RefreshAccess(new KyselyRefreshSessionRepository(db), tokens, now),
    },
    {
      provide: Logout,
      inject: [DB],
      useFactory: (db: Db) => new Logout(new KyselyRefreshSessionRepository(db), now),
    },
  ],
  exports: [ACCESS_TOKENS],
})
export class AuthModule {}
