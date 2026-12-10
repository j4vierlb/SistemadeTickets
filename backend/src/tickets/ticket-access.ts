import type { AuthUser } from '../common/auth-user.js';
import { Role } from '../users/role.enum.js';

export interface TicketOwnership {
  createdById: string;
  assignedToId: string | null;
}

export function isCreator(user: AuthUser, ticket: TicketOwnership): boolean {
  return ticket.createdById === user.id;
}

/**
 * Who can work on a ticket (change its status, edit all fields): an ADMIN, or
 * the TECHNICIAN it is assigned to. Having been assigned does not matter if the
 * user is no longer a technician.
 */
export function canManage(user: AuthUser, ticket: TicketOwnership): boolean {
  return (
    user.role === Role.ADMIN ||
    (user.role === Role.TECHNICIAN && ticket.assignedToId === user.id)
  );
}

/**
 * Visibility rule, mirrored in SQL by TicketsService (the query itself is scoped,
 * so a ticket the user cannot see is "not found" and never loaded).
 */
export function canView(user: AuthUser, ticket: TicketOwnership): boolean {
  return (
    user.role === Role.ADMIN ||
    ticket.createdById === user.id ||
    ticket.assignedToId === user.id
  );
}
