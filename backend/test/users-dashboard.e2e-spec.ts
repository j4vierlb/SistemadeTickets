import request from 'supertest';
import { TicketPriority, TicketStatus } from '../src/tickets/ticket.enums.js';
import { TEST_PASSWORD } from './helpers/test-app.js';
import {
  type World,
  as,
  insertTicket,
  resetTickets,
  setupWorld,
  teardownWorld,
} from './helpers/world.js';

describe('User administration (e2e)', () => {
  let world: World;

  beforeAll(async () => {
    world = await setupWorld();
  });
  afterAll(() => teardownWorld(world));
  beforeEach(async () => {
    // Keep the five known people; remove anyone created by a test.
    await world.admin.query(
      "DELETE FROM users WHERE email !~ '^(admin|tech[12]|user[12])@example.com$'",
    );
    await world.admin.query(
      "UPDATE users SET is_active = true, role = CASE split_part(email, '@', 1) WHEN 'admin' THEN 'ADMIN' WHEN 'tech1' THEN 'TECHNICIAN' WHEN 'tech2' THEN 'TECHNICIAN' ELSE 'USER' END, full_name = 'Persona ' || split_part(email, '@', 1)",
    );
  });

  const newUser = {
    email: 'Nueva@Example.com',
    password: 'Clave-segura-123',
    fullName: 'Persona Nueva',
    role: 'TECHNICIAN',
  };

  describe('POST /api/users', () => {
    it('creates a user with any role and returns no secrets', async () => {
      const { body } = await as(world, 'admin')
        .post('/api/users', newUser)
        .expect(201);

      expect(body).toMatchObject({
        email: 'nueva@example.com',
        fullName: 'Persona Nueva',
        role: 'TECHNICIAN',
        isActive: true,
      });
      expect(JSON.stringify(body)).not.toMatch(/hash|password|failed|locked/i);
    });

    it('creates an account that can sign in', async () => {
      await as(world, 'admin').post('/api/users', newUser).expect(201);
      await request(world.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nueva@example.com', password: newUser.password })
        .expect(200);
    });

    it('rejects duplicates, weak passwords and invalid roles', async () => {
      await as(world, 'admin').post('/api/users', newUser).expect(201);
      await as(world, 'admin')
        .post('/api/users', { ...newUser, email: 'NUEVA@example.com' })
        .expect(409);
      await as(world, 'admin')
        .post('/api/users', {
          ...newUser,
          email: 'otra@example.com',
          password: 'corta',
        })
        .expect(400);
      await as(world, 'admin')
        .post('/api/users', {
          ...newUser,
          email: 'otra@example.com',
          role: 'ROOT',
        })
        .expect(400);
      await as(world, 'admin')
        .post('/api/users', {
          ...newUser,
          email: 'otra@example.com',
          role: undefined,
        })
        .expect(400);
    });
  });

  describe('GET /api/users', () => {
    it('lists users with pagination and never returns secrets', async () => {
      const { body } = await as(world, 'admin')
        .get('/api/users?limit=2')
        .expect(200);
      expect(body).toMatchObject({ total: 5, page: 1, limit: 2 });
      expect(body.items).toHaveLength(2);
      expect(JSON.stringify(body)).not.toMatch(/hash|password|failed|locked/i);
    });

    it('filters by role and by text', async () => {
      const technicians = await as(world, 'admin')
        .get('/api/users?role=TECHNICIAN')
        .expect(200);
      expect(technicians.body.total).toBe(2);

      const search = await as(world, 'admin')
        .get('/api/users?q=USER1')
        .expect(200);
      expect(search.body.total).toBe(1);
      expect(search.body.items[0].email).toBe('user1@example.com');
    });

    it('rejects invalid filters', async () => {
      await as(world, 'admin').get('/api/users?role=ROOT').expect(400);
      await as(world, 'admin').get('/api/users?limit=1000').expect(400);
    });
  });

  describe('GET and PATCH /api/users/:id', () => {
    it('reads a user, and answers 404 for an unknown one', async () => {
      await as(world, 'admin').get(`/api/users/${world.ids.user1}`).expect(200);
      await as(world, 'admin')
        .get('/api/users/3f1c1e1e-9c0e-4b8e-8a53-2f0f6f3a9d11')
        .expect(404);
    });

    it('changes name and role', async () => {
      const { body } = await as(world, 'admin')
        .patch(`/api/users/${world.ids.user2}`, {
          fullName: '  Nombre Nuevo ',
          role: 'TECHNICIAN',
        })
        .expect(200);
      expect(body).toMatchObject({
        fullName: 'Nombre Nuevo',
        role: 'TECHNICIAN',
      });
    });

    it('applies a role change to the very next request', async () => {
      await as(world, 'user2').get('/api/dashboard/metrics').expect(403);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user2}`, { role: 'TECHNICIAN' })
        .expect(200);
      await as(world, 'user2').get('/api/dashboard/metrics').expect(200); // same token, new role
    });

    it('deactivating a user ends their access token and their refresh token at once', async () => {
      const login = await request(world.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'user2@example.com', password: TEST_PASSWORD })
        .expect(200);
      const cookie = (
        login.headers['set-cookie'] as unknown as string[]
      )[0]!.split(';')[0]!;
      const token = login.body.accessToken as string;
      const me = () =>
        request(world.app.getHttpServer())
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${token}`);

      await me().expect(200);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user2}`, { isActive: false })
        .expect(200);

      await me().expect(401);
      await request(world.app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
      await request(world.app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'user2@example.com', password: TEST_PASSWORD })
        .expect(401);
    });

    it('stops an admin from demoting or deactivating themselves', async () => {
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.admin}`, { role: 'USER' })
        .expect(409);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.admin}`, { isActive: false })
        .expect(409);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.admin}`, {
          fullName: 'Admin Renombrado',
        })
        .expect(200);
    });

    it('requires at least one field and rejects a bad value', async () => {
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user1}`, {})
        .expect(400);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user1}`, { isActive: 'yes' })
        .expect(400);
    });
  });
});

describe('Dashboard metrics (e2e)', () => {
  let world: World;

  beforeAll(async () => {
    world = await setupWorld();
  });
  afterAll(() => teardownWorld(world));
  beforeEach(() => resetTickets(world));

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

  it('returns zeros and a null average when there are no tickets', async () => {
    const { body } = await as(world, 'admin')
      .get('/api/dashboard/metrics')
      .expect(200);
    expect(body).toEqual({
      total: 0,
      byStatus: { OPEN: 0, IN_PROGRESS: 0, RESOLVED: 0, CLOSED: 0 },
      byPriority: { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 },
      averageResolutionHours: null,
    });
  });

  describe('with data', () => {
    beforeEach(async () => {
      await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.OPEN,
        priority: TicketPriority.HIGH,
      });
      await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.IN_PROGRESS,
        priority: TicketPriority.HIGH,
      });
      await insertTicket(world, {
        createdBy: 'user2',
        assignedTo: 'tech2',
        status: TicketStatus.IN_PROGRESS,
        priority: TicketPriority.LOW,
      });
      await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.RESOLVED,
        priority: TicketPriority.CRITICAL,
        createdAt: hoursAgo(10),
        resolvedAt: hoursAgo(8), // 2 h
      });
      await insertTicket(world, {
        createdBy: 'user2',
        assignedTo: 'tech2',
        status: TicketStatus.CLOSED,
        priority: TicketPriority.MEDIUM,
        createdAt: hoursAgo(10),
        resolvedAt: hoursAgo(6), // 4 h
      });
    });

    it('gives an admin the global picture', async () => {
      const { body } = await as(world, 'admin')
        .get('/api/dashboard/metrics')
        .expect(200);
      expect(body).toEqual({
        total: 5,
        byStatus: { OPEN: 1, IN_PROGRESS: 2, RESOLVED: 1, CLOSED: 1 },
        byPriority: { LOW: 1, MEDIUM: 1, HIGH: 2, CRITICAL: 1 },
        averageResolutionHours: 3,
      });
    });

    it('limits a technician to their own assigned tickets', async () => {
      const { body } = await as(world, 'tech1')
        .get('/api/dashboard/metrics')
        .expect(200);
      expect(body).toEqual({
        total: 3,
        byStatus: { OPEN: 1, IN_PROGRESS: 1, RESOLVED: 1, CLOSED: 0 },
        byPriority: { LOW: 0, MEDIUM: 0, HIGH: 2, CRITICAL: 1 },
        averageResolutionHours: 2,
      });
    });

    it('does not count soft-deleted tickets', async () => {
      await world.admin.query(
        "UPDATE tickets SET deleted_at = now() WHERE status = 'CLOSED'",
      );
      const { body } = await as(world, 'admin')
        .get('/api/dashboard/metrics')
        .expect(200);
      expect(body.total).toBe(4);
      expect(body.averageResolutionHours).toBe(2);
    });
  });
});
