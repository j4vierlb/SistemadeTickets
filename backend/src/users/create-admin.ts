import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './dto/create-user.dto.js';
import { Role } from './role.enum.js';
import type { User } from './user.entity.js';
import type { UsersService } from './users.service.js';

export interface AdminInput {
  email: string | undefined;
  password: string | undefined;
  fullName: string | undefined;
}

/**
 * Creates an ADMIN account with the same rules as the API. It never modifies an
 * existing account: an email already in use is rejected.
 */
export async function createAdmin(
  users: UsersService,
  input: AdminInput,
): Promise<User> {
  const dto = plainToInstance(CreateUserDto, { ...input, role: Role.ADMIN });
  const errors = await validate(dto);
  if (errors.length > 0) {
    const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    throw new Error([...new Set(messages)].join('; '));
  }
  return users.createUser(dto);
}
