import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { UsersService } from '../../users/users.service.js';
import type { AuthenticatedRequest } from '../auth-user.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

const MESSAGE = 'Sesión inválida o expirada';

/**
 * Global guard: every route requires a valid access token unless marked @Public().
 * The user is loaded from the database on each request, so deactivating an
 * account or changing a role takes effect immediately instead of at token expiry.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedException(MESSAGE);

    let subject: unknown;
    try {
      ({ sub: subject } = await this.jwt.verifyAsync<{ sub?: unknown }>(token));
    } catch {
      throw new UnauthorizedException(MESSAGE);
    }
    if (typeof subject !== 'string' || !isUUID(subject)) {
      throw new UnauthorizedException(MESSAGE);
    }

    const user = await this.users.findActiveById(subject);
    if (!user) throw new UnauthorizedException(MESSAGE);

    (request as AuthenticatedRequest).user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    };
    return true;
  }
}

function bearerToken(request: Request): string | undefined {
  const [scheme, value] = request.headers.authorization?.split(' ') ?? [];
  return scheme === 'Bearer' && value ? value : undefined;
}
