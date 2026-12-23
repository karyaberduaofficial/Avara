import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorResponse, ErrorCode } from '@avara/shared-types';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AvaraException } from './avara.exception';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest & { avaraRequestId?: string }>();
    const requestId = request.avaraRequestId ?? 'req_unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = 'Terjadi kesalahan internal pada server.';
    let details: ApiErrorResponse['error']['details'];

    if (exception instanceof AvaraException) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const resp = exception.getResponse();
      if (status === HttpStatus.UNAUTHORIZED) code = 'UNAUTHORIZED';
      else if (status === HttpStatus.FORBIDDEN) code = 'ACCESS_DENIED';
      else if (status === HttpStatus.NOT_FOUND) code = 'NOT_FOUND';
      else if (status === HttpStatus.TOO_MANY_REQUESTS) code = 'RATE_LIMITED';
      else code = 'VALIDATION_ERROR';
      message =
        typeof resp === 'string'
          ? resp
          : typeof (resp as Record<string, unknown>)?.message === 'string'
            ? String((resp as Record<string, unknown>).message)
            : exception.message;
    } else {
      this.logger.error(
        `Unhandled error [${requestId}]: ${exception instanceof Error ? exception.message : String(exception)}`,
      );
    }

    const body: ApiErrorResponse = {
      success: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
      },
    };

    void reply.status(status).send(body);
  }
}
