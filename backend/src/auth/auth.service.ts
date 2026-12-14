import {
  BadRequestException,
  Injectable,
  Logger,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { hash, verify } from 'argon2';
import { randomBytes } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import type { Env } from '../config/env.validation.js';
import { Role } from '../users/role.enum.js';
import type { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { RefreshToken } from './refresh-token.entity.js';
import { TokenService } from './token.service.js';

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: User;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const INVALID_CREDENTIALS =
  'Credenciales inválidas o cuenta bloqueada temporalmente';
const INVALID_REFRESH = 'Sesión inválida o expirada';
const INVALID_CURRENT_PASSWORD =
  'La contraseña actual es incorrecta o la cuenta está bloqueada temporalmente';

@Injectable()
export class AuthService implements OnModuleInit {
  /** Security audit events: structured, never containing passwords or tokens. */
  private readonly audit = new Logger('Audit');
  /** Verified against when the email does not exist, so unknown emails cost the same time as wrong passwords. */
  private dummyHash = '';

  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hash(randomBytes(16).toString('hex'));
  }

  async register(dto: RegisterDto): Promise<User> {
    const user = await this.users.createUser({
      email: dto.email,
      fullName: dto.fullName,
      password: dto.password,
      role: Role.USER, // never taken from the request
    });
    this.audit.log({ event: 'USER_REGISTERED', userId: user.id });
    return user;
  }

  async login(dto: LoginDto, ip: string | undefined): Promise<Session> {
    const user = await this.users.findByEmail(dto.email);

    // Always verify, even without a user, so response time does not reveal which emails exist.
    const passwordOk = await verify(
      user?.passwordHash ?? this.dummyHash,
      dto.password,
    ).catch(() => false);
    const locked = !!user?.lockedUntil && user.lockedUntil > new Date();

    if (!user || !passwordOk || !user.isActive || locked) {
      await this.onLoginFailure(user, passwordOk, locked, ip);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await this.users.resetLoginFailures(user.id);
    }
    this.audit.log({ event: 'LOGIN_SUCCESS', userId: user.id, ip });
    return this.issueSession(user);
  }

  /**
   * Ends every session of the user and returns a fresh one for the caller.
   * A wrong current password answers 400, not 401: the access token is fine,
   * and a 401 would make the client try to renew it.
   */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    ip: string | undefined,
  ): Promise<Session> {
    const user = await this.users.findActiveById(userId);
    if (!user) throw new UnauthorizedException(INVALID_REFRESH);

    const passwordOk = await verify(
      user.passwordHash,
      dto.currentPassword,
    ).catch(() => false);
    const locked = !!user.lockedUntil && user.lockedUntil > new Date();
    if (!passwordOk || locked) {
      // Same lockout as login: a stolen access token must not allow guessing the password.
      await this.onLoginFailure(user, passwordOk, locked, ip);
      throw new BadRequestException(INVALID_CURRENT_PASSWORD);
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException(
        'La contraseña nueva debe ser distinta de la actual',
      );
    }

    await this.users.setPassword(user.id, dto.newPassword);
    this.audit.log({ event: 'PASSWORD_CHANGED', userId: user.id, ip });
    return this.issueSession(user);
  }

  /**
   * Rotates the refresh token: each one is single-use. Presenting one that was
   * already used means it was probably stolen, so every session of that user is revoked.
   */
  async refresh(rawToken: string | undefined): Promise<Session> {
    if (!rawToken) throw new UnauthorizedException(INVALID_REFRESH);

    const stored = await this.refreshTokens.findOne({
      where: { tokenHash: this.tokens.hashToken(rawToken) },
    });
    if (!stored) throw new UnauthorizedException(INVALID_REFRESH);

    // Atomic claim: only one concurrent request can flip revoked_at from NULL.
    const claimed = stored.revokedAt
      ? { affected: 0 }
      : await this.refreshTokens.update(
          { id: stored.id, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
    if (claimed.affected !== 1) {
      await this.users.revokeSessions(stored.userId);
      this.audit.warn({ event: 'REFRESH_TOKEN_REUSE', userId: stored.userId });
      throw new UnauthorizedException(INVALID_REFRESH);
    }

    if (stored.expiresAt <= new Date()) {
      throw new UnauthorizedException(INVALID_REFRESH);
    }
    const user = await this.users.findActiveById(stored.userId);
    if (!user) throw new UnauthorizedException(INVALID_REFRESH);

    return this.issueSession(user);
  }

  /** Revokes the presented refresh token. Idempotent: an unknown or already-revoked token is not an error. */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const result = await this.refreshTokens.update(
      { tokenHash: this.tokens.hashToken(rawToken), revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (result.affected) this.audit.log({ event: 'LOGOUT' });
  }

  private async issueSession(user: User): Promise<Session> {
    const refresh = this.tokens.generateRefreshToken();
    await this.refreshTokens.insert({
      userId: user.id,
      tokenHash: refresh.hash,
      expiresAt: new Date(
        Date.now() +
          this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * DAY_MS,
      ),
    });
    return {
      accessToken: await this.tokens.signAccessToken(user.id),
      refreshToken: refresh.token,
      user,
    };
  }

  private async onLoginFailure(
    user: User | null,
    passwordOk: boolean,
    locked: boolean,
    ip: string | undefined,
  ): Promise<void> {
    // Only wrong passwords on an existing, currently unlocked account count toward the lock.
    if (user && !passwordOk && !locked) {
      const lockedUntil = await this.users.registerFailedLogin(
        user.id,
        this.config.get('LOGIN_MAX_ATTEMPTS', { infer: true }),
        this.config.get('LOGIN_LOCKOUT_MINUTES', { infer: true }),
      );
      if (lockedUntil) {
        this.audit.warn({
          event: 'ACCOUNT_LOCKED',
          userId: user.id,
          lockedUntil,
          ip,
        });
      }
    }
    this.audit.warn({ event: 'LOGIN_FAILED', userId: user?.id, ip });
  }
}
