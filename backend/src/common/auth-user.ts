import type { Request } from 'express';
import type { Role } from '../users/role.enum.js';

/** The authenticated user attached to the request by JwtAuthGuard. */
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export type AuthenticatedRequest = Request & { user: AuthUser };
