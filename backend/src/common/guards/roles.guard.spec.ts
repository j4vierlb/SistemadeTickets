import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../users/role.enum.js';
import { RolesGuard } from './roles.guard.js';

function contextFor(
  user: { role: Role } | undefined,
  required: Role[] | undefined,
) {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(required);
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
  return { guard: new RolesGuard(reflector), context };
}

describe('RolesGuard', () => {
  it('allows any authenticated user when no roles are required', () => {
    const { guard, context } = contextFor({ role: Role.USER }, undefined);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows a user whose role is in the list', () => {
    const { guard, context } = contextFor({ role: Role.TECHNICIAN }, [
      Role.TECHNICIAN,
      Role.ADMIN,
    ]);
    expect(guard.canActivate(context)).toBe(true);
  });

  it.each([Role.USER, Role.TECHNICIAN])(
    'denies %s on an ADMIN-only route',
    (role) => {
      const { guard, context } = contextFor({ role }, [Role.ADMIN]);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    },
  );

  it('denies when there is no user at all (fail closed)', () => {
    const { guard, context } = contextFor(undefined, [Role.ADMIN]);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
