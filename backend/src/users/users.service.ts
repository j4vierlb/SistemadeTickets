import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUniqueViolation } from '../database/errors.js';
import type { Role } from './role.enum.js';
import { User } from './user.entity.js';

export interface NewUser {
  email: string;
  passwordHash: string;
  fullName: string;
  role: Role;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOne({ where: { email } });
  }

  findActiveById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id, isActive: true } });
  }

  async create(data: NewUser): Promise<User> {
    try {
      return await this.users.save(this.users.create(data));
    } catch (error) {
      // Insert and catch instead of "check then insert": two concurrent requests could both pass a check.
      if (isUniqueViolation(error)) {
        throw new ConflictException('El correo ya está registrado');
      }
      throw error;
    }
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
