import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../users/role.enum.js';

export const ROLES_KEY = 'roles';

/** Restricts a route to the given roles. Without it, any authenticated user may call it. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
