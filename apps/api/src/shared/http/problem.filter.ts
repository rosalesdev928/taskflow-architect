import { STATUS_CODES } from 'node:http';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError, type AppErrorCode } from '../domain/app-error.js';

const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  invalid: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unprocessable: 422,
};

interface Failure {
  status: number;
  detail?: string;
  errors?: string[];
}

/** Turns every error into an RFC 9457 problem document. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    sendProblem(exception, http.getRequest<FastifyRequest>(), http.getResponse<FastifyReply>());
  }
}

const logger = new Logger('Problem');

export function sendProblem(
  exception: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const { status, ...extra } = describe(exception);
  if (status >= 500) {
    const trace = exception instanceof Error ? exception.stack : String(exception);
    logger.error({ msg: 'request failed', requestId: request.id, trace });
  }
  reply
    .status(status)
    .header('content-type', 'application/problem+json')
    .send(
      JSON.stringify({
        type: 'about:blank',
        title: STATUS_CODES[status] ?? 'Error',
        status,
        ...extra,
        requestId: request.id,
      }),
    );
}

function describe(exception: unknown): Failure {
  if (exception instanceof AppError) {
    return { status: STATUS_BY_CODE[exception.code], detail: exception.message };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const body = exception.getResponse();
    const message = typeof body === 'object' && 'message' in body ? body.message : body;
    if (Array.isArray(message))
      return { status, detail: 'The request is not valid', errors: message };
    return { status, detail: status < 500 ? String(message) : 'Unexpected error' };
  }
  // Fastify rejects malformed or oversized bodies with a plain error that has a status code.
  if (exception instanceof Error && 'statusCode' in exception) {
    const status = Number(exception.statusCode);
    if (status >= 400 && status < 500) return { status, detail: exception.message };
  }
  return { status: 500, detail: 'Unexpected error' };
}
