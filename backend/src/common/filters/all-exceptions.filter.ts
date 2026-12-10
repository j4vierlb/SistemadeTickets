import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
}

const GENERIC_500 = 'Error interno del servidor';

/**
 * Single place where every error becomes a response. Known HTTP errors keep
 * their message; anything unexpected is logged server-side and answered with
 * a generic 500: no stack traces or internals ever reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const body = this.toBody(exception);
    if (body.statusCode >= 500) {
      this.logger.error(
        { method: request.method, path: request.path, status: body.statusCode },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      const message =
        typeof payload === 'string'
          ? payload
          : ((payload as { message?: string | string[] }).message ??
            exception.message);
      return {
        statusCode: status,
        error: HttpStatus[status] ?? 'Error',
        message: this.publicMessage(status, message),
      };
    }

    // Errors raised by the HTTP layer itself, such as malformed JSON or an oversized body.
    const status = clientErrorStatus(exception);
    if (status) {
      return {
        statusCode: status,
        error: HttpStatus[status] ?? 'Bad Request',
        message: 'Solicitud inválida',
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'INTERNAL_SERVER_ERROR',
      message: GENERIC_500,
    };
  }

  private publicMessage(
    status: number,
    message: string | string[],
  ): string | string[] {
    if (status >= 500) return GENERIC_500;
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return 'Demasiadas solicitudes. Intenta de nuevo más tarde';
    }
    return message;
  }
}

function clientErrorStatus(exception: unknown): number | undefined {
  if (typeof exception !== 'object' || exception === null) return undefined;
  const status = (exception as { status?: unknown }).status;
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : undefined;
}
