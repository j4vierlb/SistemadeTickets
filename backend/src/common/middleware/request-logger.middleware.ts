import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../auth-user.js';

const logger = new Logger('HTTP');

/**
 * Structured access log. Deliberately omits the query string, headers and body:
 * they can carry tokens or passwords.
 */
export function requestLogger(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const startedAt = process.hrtime.bigint();
  response.on('finish', () => {
    if (request.path === '/health') return;
    logger.log({
      method: request.method,
      path: request.path,
      status: response.statusCode,
      durationMs: Number((process.hrtime.bigint() - startedAt) / 1_000_000n),
      userId: (request as Partial<AuthenticatedRequest>).user?.id,
      ip: request.ip,
    });
  });
  next();
}
