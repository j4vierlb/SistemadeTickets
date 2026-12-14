import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { hash } from 'argon2';
import { IsNull, Repository } from 'typeorm';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import type { AuthUser } from '../common/auth-user.js';
import { containsPattern } from '../common/like.js';
import type { Page } from '../common/dto/pagination-query.dto.js';
import { isUniqueViolation } from '../database/errors.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { Role } from './role.enum.js';
import { User } from './user.entity.js';

export interface NewUser {
  email: string;
  password: string;
  fullName: string;
  role: Role;
}

/** Public shape of a user: never includes the password hash or lockout fields. */
export interface UserView {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  createdAt: Date;
}

export function toUserView(user: User): UserView {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class UsersService {
  private readonly audit = new Logger('Audit');

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOne({ where: { email } });
  }

  findActiveById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id, isActive: true } });
  }

  async createUser(data: NewUser): Promise<User> {
    try {
      return await this.users.save(
        this.users.create({
          email: data.email,
          fullName: data.fullName,
          role: data.role,
          passwordHash: await hash(data.password),
        }),
      );
    } catch (error) {
      // Insert and catch instead of "check then insert": two concurrent requests could both pass a check.
      if (isUniqueViolation(error)) {
        throw new ConflictException('El correo ya está registrado');
      }
      throw error;
    }
  }

  async createByAdmin(dto: CreateUserDto, actor: AuthUser): Promise<User> {
    const user = await this.createUser(dto);
    this.audit.log({
      event: 'USER_CREATED_BY_ADMIN',
      actorId: actor.id,
      userId: user.id,
      role: user.role,
    });
    return user;
  }

  async list(query: ListUsersQueryDto): Promise<Page<UserView>> {
    const qb = this.users.createQueryBuilder('u');
    if (query.role) qb.andWhere('u.role = :role', { role: query.role });
    if (query.q) {
      qb.andWhere('(u.fullName ILIKE :q OR u.email ILIKE :q)', {
        q: containsPattern(query.q),
      });
    }
    const [items, total] = await qb
      .orderBy('u.fullName', 'ASC')
      .addOrderBy('u.id', 'ASC')
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getManyAndCount();
    return {
      items: items.map(toUserView),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getById(id: string): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return user;
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser): Promise<User> {
    const user = await this.getById(id);

    const changesRole = dto.role !== undefined && dto.role !== user.role;
    if (id === actor.id && (changesRole || dto.isActive === false)) {
      // Prevents an admin from locking everyone out by demoting or disabling themselves.
      throw new ConflictException(
        'No puedes cambiar tu propio rol ni desactivar tu propia cuenta',
      );
    }

    const changes: Partial<Pick<User, 'fullName' | 'role' | 'isActive'>> = {};
    if (dto.fullName !== undefined) changes.fullName = dto.fullName;
    if (dto.role !== undefined) changes.role = dto.role;
    if (dto.isActive !== undefined) changes.isActive = dto.isActive;
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException('Indica al menos un campo para modificar');
    }

    await this.users.update(id, changes);

    if (dto.isActive === false) {
      // End the user's sessions now: their refresh tokens could otherwise outlive the deactivation.
      await this.revokeSessions(id);
    }
    this.audit.log({
      event: changesRole ? 'ROLE_CHANGED' : 'USER_UPDATED',
      actorId: actor.id,
      userId: id,
      fields: Object.keys(changes),
      ...(changesRole && { from: user.role, to: dto.role }),
    });
    return this.getById(id);
  }

  /** Stores a new password, clears any lockout and ends every session, all or nothing. */
  async setPassword(id: string, password: string): Promise<void> {
    const passwordHash = await hash(password);
    await this.users.manager.transaction(async (manager) => {
      await manager.update(User, id, {
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
      });
      await this.revokeSessions(id, manager.getRepository(RefreshToken));
    });
  }

  async resetPasswordByAdmin(
    id: string,
    password: string,
    actor: AuthUser,
  ): Promise<void> {
    if (id === actor.id) {
      // Otherwise a stolen access token could take over the account without knowing the password.
      throw new ConflictException(
        'Para cambiar tu propia contraseña usa /auth/password',
      );
    }
    await this.getById(id);
    await this.setPassword(id, password);
    this.audit.log({
      event: 'PASSWORD_RESET_BY_ADMIN',
      actorId: actor.id,
      userId: id,
    });
  }

  async revokeSessions(
    userId: string,
    tokens: Repository<RefreshToken> = this.refreshTokens,
  ): Promise<void> {
    await tokens.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  /**
   * Counts a failed login in a single atomic statement. When the counter
   * reaches `maxAttempts` the account is locked and the counter restarts.
   * Returns the lock expiry if this failure locked the account.
   */
  async registerFailedLogin(
    id: string,
    maxAttempts: number,
    lockMinutes: number,
  ): Promise<Date | null> {
    const reachesLimit = '"failed_login_attempts" + 1 >= :maxAttempts';
    const result = await this.users
      .createQueryBuilder()
      .update(User)
      .set({
        failedLoginAttempts: () =>
          `CASE WHEN ${reachesLimit} THEN 0 ELSE "failed_login_attempts" + 1 END`,
        lockedUntil: () =>
          `CASE WHEN ${reachesLimit} THEN now() + make_interval(mins => :lockMinutes) ELSE "locked_until" END`,
      })
      .setParameters({ maxAttempts, lockMinutes })
      .where('id = :id', { id })
      .returning(['failed_login_attempts', 'locked_until'])
      .execute();

    const row = (
      result.raw as Array<{
        failed_login_attempts: number;
        locked_until: Date | null;
      }>
    )[0];
    const justLocked = row?.failed_login_attempts === 0 && row.locked_until;
    return justLocked ? row.locked_until : null;
  }

  async resetLoginFailures(id: string): Promise<void> {
    await this.users.update(id, { failedLoginAttempts: 0, lockedUntil: null });
  }
}
