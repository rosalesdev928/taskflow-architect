import { Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { RateLimit, UserId } from '../../shared/http/decorators.js';
import { GetReport } from '../application/get-report.js';
import { RequestReport } from '../application/request-report.js';
import { ReportResponse } from './report.dto.js';

@ApiTags('reports')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@Controller('reports')
export class ReportsController {
  constructor(
    @Inject(RequestReport) private readonly requestReport: RequestReport,
    @Inject(GetReport) private readonly getReport: GetReport,
  ) {}

  @Post()
  @HttpCode(202)
  @RateLimit('report')
  @ApiAcceptedResponse({
    type: ReportResponse,
    description: 'Poll the Location header',
    headers: { Location: { schema: { type: 'string' } } },
  })
  async request(
    @UserId() userId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ReportResponse> {
    const report = await this.requestReport.execute(userId);
    reply.header('location', `/api/v1/reports/${report.id}`);
    return ReportResponse.from(report);
  }

  @Get(':id')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBadRequestResponse()
  @ApiOkResponse({ type: ReportResponse })
  @ApiNotFoundResponse()
  async get(
    @UserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReportResponse> {
    return ReportResponse.from(await this.getReport.execute(userId, id));
  }
}
