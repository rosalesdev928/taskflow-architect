import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type AppConfig, CONFIG } from '../../config.js';
import { AppError } from '../../shared/domain/app-error.js';
import { Public, RateLimit } from '../../shared/http/decorators.js';
import { RegisterUser } from '../application/register-user.js';
import { Login, Logout, RefreshAccess, type SessionTokens } from '../application/sessions.js';
import { LoginDto, RegisterDto, SessionResponse, UserResponse } from './auth.dto.js';

const REFRESH_COOKIE = 'refresh_token';

@ApiTags('auth')
@Public()
@RateLimit('auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(RegisterUser) private readonly registerUser: RegisterUser,
    @Inject(Login) private readonly loginUser: Login,
    @Inject(RefreshAccess) private readonly refreshAccess: RefreshAccess,
    @Inject(Logout) private readonly logoutUser: Logout,
  ) {}

  @Post('register')
  @ApiCreatedResponse({ type: UserResponse })
  @ApiConflictResponse({ description: 'The email is already registered' })
  register(@Body() body: RegisterDto): Promise<UserResponse> {
    return this.registerUser.execute(body.email, body.password);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionResponse, description: 'Also sets the refresh cookie' })
  @ApiUnauthorizedResponse()
  async login(
    @Req() request: FastifyRequest,
    @Body() body: LoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    this.assertTrustedOrigin(request);
    return this.respond(reply, await this.loginUser.execute(body.email, body.password));
  }

  @Post('refresh')
  @HttpCode(200)
  @RateLimit('default')
  @ApiCookieAuth()
  @ApiOkResponse({ type: SessionResponse, description: 'Also rotates the refresh cookie' })
  @ApiUnauthorizedResponse()
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    this.assertTrustedOrigin(request);
    const token = request.cookies[REFRESH_COOKIE];
    if (!token) throw new AppError('unauthorized', 'There is no active session');
    return this.respond(reply, await this.refreshAccess.execute(token));
  }

  @Post('logout')
  @HttpCode(204)
  @RateLimit('default')
  @ApiCookieAuth()
  @ApiNoContentResponse()
  async logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    this.assertTrustedOrigin(request);
    const token = request.cookies[REFRESH_COOKIE];
    if (token) await this.logoutUser.execute(token);
    reply.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  /**
   * Browsers send and store the cookie on their own, so requests that use or
   * set it must come from a known site.
   */
  private assertTrustedOrigin(request: FastifyRequest): void {
    const { origin } = request.headers;
    if (origin && !this.config.webOrigins.includes(origin)) {
      throw new AppError('forbidden', 'Origin not allowed');
    }
  }

  private respond(reply: FastifyReply, session: SessionTokens): SessionResponse {
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.cookieOptions(),
      expires: session.refreshExpiresAt,
    });
    reply.header('cache-control', 'no-store');
    return { accessToken: session.accessToken, expiresIn: session.expiresInSeconds };
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict' as const,
      path: '/api/v1/auth',
    };
  }
}
