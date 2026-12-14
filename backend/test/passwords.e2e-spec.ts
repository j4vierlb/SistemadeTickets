import request from 'supertest';
import { RefreshToken } from '../src/auth/refresh-token.entity.js';
import { createAdmin } from '../src/users/create-admin.js';
import { User } from '../src/users/user.entity.js';
import { UsersService } from '../src/users/users.service.js';
import { TEST_PASSWORD } from './helpers/test-app.js';
import {
  type Person,
  type World,
  as,
  randomUuid,
  setupWorld,
  teardownWorld,
} from './helpers/world.js';

const NEW_PASSWORD = 'Otra-clave-segura-9';

describe('Passwords and first ADMIN (e2e)', () => {
  let world: World;

  // A fresh world per test: these tests change passwords and end sessions.
  beforeEach(async () => {
    world = await setupWorld();
  });
  afterEach(() => teardownWorld(world));

  const login = (person: Person, password: string) =>
    request(world.app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: `${person}@example.com`, password });

  const refresh = (cookie: string) =>
    request(world.app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', cookie);

  const cookieOf = (response: request.Response): string =>
    response.headers['set-cookie']![0]!.split(';')[0]!;

  const change = (currentPassword: string, newPassword: string) =>
    as(world, 'user1').put('/api/auth/password', {
      currentPassword,
      newPassword,
    });

  describe('PUT /api/auth/password', () => {
    it('changes the password, ends other sessions and keeps the caller signed in', async () => {
      const other = cookieOf(await login('user1', TEST_PASSWORD).expect(200));

      const response = await change(TEST_PASSWORD, NEW_PASSWORD).expect(200);

      expect(response.body.accessToken).toBeDefined();
      await refresh(cookieOf(response)).expect(200);
      await refresh(other).expect(401);
      await login('user1', TEST_PASSWORD).expect(401);
      await login('user1', NEW_PASSWORD).expect(200);
    });

    it('rejects a wrong current password, a weak one and the same one', async () => {
      await change('incorrecta-123', NEW_PASSWORD).expect(400);
      await change(TEST_PASSWORD, 'corta').expect(400);
      await change(TEST_PASSWORD, TEST_PASSWORD).expect(400);
      await login('user1', TEST_PASSWORD).expect(200);
    });

    it('locks the account after repeated wrong guesses', async () => {
      for (let i = 0; i < 5; i++) {
        await change('incorrecta-123', NEW_PASSWORD).expect(400);
      }
      await change(TEST_PASSWORD, NEW_PASSWORD).expect(400);
      await login('user1', TEST_PASSWORD).expect(401);
    });
  });

  describe('PUT /api/users/:id/password', () => {
    const reset = (who: Person, id: string, password = NEW_PASSWORD) =>
      as(world, who).put(`/api/users/${id}/password`, { password });

    it('lets an ADMIN set a password, ending sessions and lifting the lock', async () => {
      const session = cookieOf(await login('user1', TEST_PASSWORD).expect(200));
      for (let i = 0; i < 5; i++) {
        await login('user1', 'incorrecta-123').expect(401);
      }

      await reset('admin', world.ids.user1).expect(204);

      await refresh(session).expect(401);
      await login('user1', TEST_PASSWORD).expect(401);
      await login('user1', NEW_PASSWORD).expect(200);
    });

    it('is ADMIN-only and changes nothing when refused', async () => {
      await reset('user1', world.ids.user2).expect(403);
      await reset('tech1', world.ids.user2).expect(403);
      await login('user2', TEST_PASSWORD).expect(200);
    });

    it('rejects the own account, unknown users and weak passwords', async () => {
      await reset('admin', world.ids.admin).expect(409);
      await reset('admin', randomUuid).expect(404);
      await reset('admin', world.ids.user1, 'corta').expect(400);
    });
  });

  describe('createAdmin', () => {
    const users = () =>
      new UsersService(
        world.admin.getRepository(User),
        world.admin.getRepository(RefreshToken),
      );
    const input = {
      email: ' Jefa@Example.com ',
      password: NEW_PASSWORD,
      fullName: 'Primera Admin',
    };

    it('creates an ADMIN that can sign in', async () => {
      await createAdmin(users(), input);

      const { body } = await request(world.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'jefa@example.com', password: NEW_PASSWORD })
        .expect(200);
      expect(body.user.role).toBe('ADMIN');
    });

    it('never touches an existing account', async () => {
      await expect(
        createAdmin(users(), { ...input, email: 'user1@example.com' }),
      ).rejects.toThrow('ya está registrado');

      const { body } = await login('user1', TEST_PASSWORD).expect(200);
      expect(body.user.role).toBe('USER');
    });

    it('applies the same rules as the API', async () => {
      await expect(
        createAdmin(users(), { ...input, password: 'corta' }),
      ).rejects.toThrow('contraseña');
      await expect(
        createAdmin(users(), { ...input, email: undefined }),
      ).rejects.toThrow('correo');
    });
  });
});
