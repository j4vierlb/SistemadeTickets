import { describe, expect, it } from 'vitest';
import type { AuthUser } from '../common/auth-user.js';
import { Role } from '../users/role.enum.js';
import { canManage, canView, isCreator } from './ticket-access.js';

const user = (id: string, role: Role): AuthUser => ({
  id,
  email: `${id}@example.com`,
  fullName: id,
  role,
});

const ticket = { createdById: 'creator', assignedToId: 'tech' };

describe('ticket access rules', () => {
  it('lets an ADMIN manage and view everything', () => {
    const admin = user('admin', Role.ADMIN);
    expect(canManage(admin, ticket)).toBe(true);
    expect(canView(admin, ticket)).toBe(true);
  });

  it('lets only the assigned TECHNICIAN manage a ticket', () => {
    expect(canManage(user('tech', Role.TECHNICIAN), ticket)).toBe(true);
    expect(canManage(user('other', Role.TECHNICIAN), ticket)).toBe(false);
    expect(
      canManage(user('tech', Role.TECHNICIAN), {
        ...ticket,
        assignedToId: null,
      }),
    ).toBe(false);
  });

  it('does not let the creator manage the ticket just for creating it', () => {
    expect(canManage(user('creator', Role.USER), ticket)).toBe(false);
    expect(isCreator(user('creator', Role.USER), ticket)).toBe(true);
  });

  it('ignores a stale assignment if the user is no longer a technician', () => {
    expect(canManage(user('tech', Role.USER), ticket)).toBe(false);
  });

  it('shows a ticket only to its creator, its assignee and ADMINs', () => {
    expect(canView(user('creator', Role.USER), ticket)).toBe(true);
    expect(canView(user('tech', Role.TECHNICIAN), ticket)).toBe(true);
    expect(canView(user('stranger', Role.USER), ticket)).toBe(false);
    expect(canView(user('stranger', Role.TECHNICIAN), ticket)).toBe(false);
  });
});
