import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { UserId } from '../../shared/http/decorators.js';
import { GetUser } from '../application/get-user.js';
import { UserResponse } from './auth.dto.js';

@ApiTags('users')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@Controller('users')
export class UsersController {
  constructor(@Inject(GetUser) private readonly getUser: GetUser) {}

  @Get('me')
  @ApiOkResponse({ type: UserResponse })
  me(@UserId() userId: string): Promise<UserResponse> {
    return this.getUser.execute(userId);
  }
}
