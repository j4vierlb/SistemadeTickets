import { DataSource } from 'typeorm';
import { TicketPriority, TicketStatus } from '../src/tickets/ticket.enums.js';
import {
  type Person,
  type World,
  as,
  insertTicket,
  randomUuid,
  resetTickets,
  setupWorld,
  teardownWorld,
} from './helpers/world.js';

/**
 * Negative authorization tests: who must be DENIED. Each case also checks that
 * the data did not change, because a denied request that still wrote something is a bug.
 */
describe('Authorization (e2e)', () => {
  let world: World;

  beforeAll(async () => {
    world = await setupWorld();
  });
  afterAll(() => teardownWorld(world));
  beforeEach(() => resetTickets(world));

  describe('unauthenticated requests', () => {
    const routes: Array<[string, string, object?]> = [
      ['GET', '/api/tickets'],
      [
        'POST',
        '/api/tickets',
        { title: 'abc', description: 'x', category: 'HARDWARE' },
      ],
      ['GET', `/api/tickets/${randomUuid}`],
      ['PATCH', `/api/tickets/${randomUuid}`, { title: 'abc' }],
      ['PATCH', `/api/tickets/${randomUuid}/status`, { status: 'CLOSED' }],
      ['PATCH', `/api/tickets/${randomUuid}/assignee`, { assignedToId: null }],
      ['DELETE', `/api/tickets/${randomUuid}`],
      ['GET', `/api/tickets/${randomUuid}/history`],
      ['GET', `/api/tickets/${randomUuid}/comments`],
      ['POST', `/api/tickets/${randomUuid}/comments`, { body: 'hola' }],
      ['GET', '/api/users'],
      ['POST', '/api/users', {}],
      ['GET', `/api/users/${randomUuid}`],
      ['PATCH', `/api/users/${randomUuid}`, {}],
      ['GET', '/api/dashboard/metrics'],
      ['GET', '/api/auth/me'],
      ['PUT', '/api/auth/password', {}],
      ['PUT', `/api/users/${randomUuid}/password`, {}],
    ];

    it.each(routes)('%s %s answers 401', async (method, url, body) => {
      const client = as(world, null);
      const call = {
        GET: () => client.get(url),
        POST: () => client.post(url, body),
        PATCH: () => client.patch(url, body),
        PUT: () => client.put(url, body),
        DELETE: () => client.delete(url),
      }[method]!;
      await call().expect(401);
    });
  });

  describe('role restrictions', () => {
    const adminOnly: Array<[string, string, object?]> = [
      ['GET', '/api/users'],
      [
        'POST',
        '/api/users',
        {
          email: 'x@y.cl',
          password: 'Clave-segura-1',
          fullName: 'Xx',
          role: 'ADMIN',
        },
      ],
      ['GET', `/api/users/${randomUuid}`],
      ['PATCH', `/api/users/${randomUuid}`, { role: 'ADMIN' }],
      ['PATCH', `/api/tickets/${randomUuid}/assignee`, { assignedToId: null }],
      ['DELETE', `/api/tickets/${randomUuid}`],
    ];

    it.each(['user1', 'tech1'] as Person[])(
      '%s cannot use ADMIN routes (403, whether or not the resource exists)',
      async (person) => {
        for (const [method, url, body] of adminOnly) {
          const client = as(world, person);
          const call = {
            GET: () => client.get(url),
            POST: () => client.post(url, body),
            PATCH: () => client.patch(url, body),
            DELETE: () => client.delete(url),
          }[method]!;
          const response = await call();
          expect(response.status, `${method} ${url} as ${person}`).toBe(403);
        }
      },
    );

    it('a USER cannot read the dashboard, a TECHNICIAN and an ADMIN can', async () => {
      await as(world, 'user1').get('/api/dashboard/metrics').expect(403);
      await as(world, 'tech1').get('/api/dashboard/metrics').expect(200);
      await as(world, 'admin').get('/api/dashboard/metrics').expect(200);
    });
  });

  describe("IDOR / BOLA: someone else's ticket", () => {
    let ticketId: string;
    beforeEach(async () => {
      ticketId = await insertTicket(world, {
        createdBy: 'user1',
        title: 'Privado de user1',
      });
    });

    const attacks: Array<[string, (id: string) => [string, object?]]> = [
      ['read it', (id) => [`GET /api/tickets/${id}`]],
      ['edit it', (id) => [`PATCH /api/tickets/${id}`, { title: 'Hackeado' }]],
      [
        'change its status',
        (id) => [`PATCH /api/tickets/${id}/status`, { status: 'IN_PROGRESS' }],
      ],
      ['read its history', (id) => [`GET /api/tickets/${id}/history`]],
      ['read its comments', (id) => [`GET /api/tickets/${id}/comments`]],
      [
        'comment on it',
        (id) => [`POST /api/tickets/${id}/comments`, { body: 'intruso' }],
      ],
    ];

    const attempt = (who: Person, spec: [string, object?]) => {
      const [line, body] = spec;
      const [method, url] = line.split(' ') as [string, string];
      const client = as(world, who);
      return {
        GET: () => client.get(url),
        PATCH: () => client.patch(url, body),
        POST: () => client.post(url, body),
      }[method]!();
    };

    it.each(attacks)(
      'user2 cannot %s: answers 404, identical to a ticket that does not exist',
      async (_name, build) => {
        const foreign = await attempt('user2', build(ticketId));
        const missing = await attempt('user2', build(randomUuid));

        expect(foreign.status).toBe(404);
        expect(foreign.body).toEqual(missing.body); // no hint that the ticket exists
      },
    );

    it.each(attacks)(
      'an unassigned technician cannot %s either',
      async (_name, build) => {
        await attempt('tech2', build(ticketId)).then((r) =>
          expect(r.status).toBe(404),
        );
      },
    );

    it('left the ticket untouched after all the attacks', async () => {
      for (const [, build] of attacks) await attempt('user2', build(ticketId));

      const [row] = await world.admin.query(
        `SELECT title, status,
                (SELECT count(*) FROM comments WHERE ticket_id = $1)::int AS comments,
                (SELECT count(*) FROM ticket_status_history WHERE ticket_id = $1)::int AS history
           FROM tickets WHERE id = $1`,
        [ticketId],
      );
      expect(row).toEqual({
        title: 'Privado de user1',
        status: 'OPEN',
        comments: 0,
        history: 1,
      });
    });

    it('does not list it for other users, nor count it in their totals', async () => {
      const list = await as(world, 'user2').get('/api/tickets').expect(200);
      expect(list.body).toMatchObject({ items: [], total: 0 });

      const asOwner = await as(world, 'user1').get('/api/tickets').expect(200);
      expect(asOwner.body.total).toBe(1);
    });

    it("cannot be reached by filtering on someone else's data", async () => {
      const response = await as(world, 'user2')
        .get(`/api/tickets?assignedTo=${world.ids.tech1}&q=Privado`)
        .expect(200);
      expect(response.body.total).toBe(0);
    });

    it('is visible to its creator, to the assigned technician and to an admin', async () => {
      await world.admin.query(
        'UPDATE tickets SET assigned_to = $1 WHERE id = $2',
        [world.ids.tech1, ticketId],
      );
      for (const who of ['user1', 'tech1', 'admin'] as Person[]) {
        await as(world, who).get(`/api/tickets/${ticketId}`).expect(200);
      }
      await as(world, 'tech2').get(`/api/tickets/${ticketId}`).expect(404);
    });
  });

  describe('visibility by role in the list', () => {
    beforeEach(async () => {
      await insertTicket(world, {
        createdBy: 'user1',
        title: 'u1 sin asignar',
      });
      await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        title: 'u1 para tech1',
      });
      await insertTicket(world, {
        createdBy: 'user2',
        assignedTo: 'tech2',
        title: 'u2 para tech2',
      });
      await insertTicket(world, {
        createdBy: 'tech1',
        title: 'creado por tech1',
      });
    });

    const titles = async (who: Person) =>
      (await as(world, who).get('/api/tickets').expect(200)).body.items
        .map((t: { title: string }) => t.title)
        .sort();

    it('USER sees only what they created', async () => {
      expect(await titles('user1')).toEqual([
        'u1 para tech1',
        'u1 sin asignar',
      ]);
      expect(await titles('user2')).toEqual(['u2 para tech2']);
    });

    it('TECHNICIAN sees what is assigned to them plus what they created', async () => {
      expect(await titles('tech1')).toEqual([
        'creado por tech1',
        'u1 para tech1',
      ]);
      expect(await titles('tech2')).toEqual(['u2 para tech2']);
    });

    it('ADMIN sees everything', async () => {
      expect(await titles('admin')).toHaveLength(4);
    });
  });

  describe("privilege escalation by a ticket's own creator", () => {
    let ticketId: string;
    beforeEach(async () => {
      ticketId = await insertTicket(world, {
        createdBy: 'user1',
        priority: TicketPriority.LOW,
      });
    });

    it('cannot change priority or category (403), only title and description', async () => {
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}`, { priority: 'CRITICAL' })
        .expect(403);
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}`, { category: 'NETWORK' })
        .expect(403);
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}`, { title: 'Título corregido' })
        .expect(200);

      const [row] = await world.admin.query(
        'SELECT priority FROM tickets WHERE id = $1',
        [ticketId],
      );
      expect(row.priority).toBe('LOW');
    });

    it('cannot edit once the ticket is no longer open (409)', async () => {
      await world.admin.query(
        "UPDATE tickets SET status = 'IN_PROGRESS', assigned_to = $1 WHERE id = $2",
        [world.ids.tech1, ticketId],
      );
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}`, { title: 'Tarde' })
        .expect(409);
    });

    it.each([
      ['start work', TicketStatus.IN_PROGRESS],
      ['mark it resolved', TicketStatus.RESOLVED],
    ])('cannot %s (403)', async (_label, status) => {
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}/status`, { status })
        .expect(403);
    });

    it('can only close a ticket that was resolved, never reopen it', async () => {
      await world.admin.query(
        "UPDATE tickets SET status = 'RESOLVED', assigned_to = $1, resolved_at = now() WHERE id = $2",
        [world.ids.tech1, ticketId],
      );
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}/status`, { status: 'IN_PROGRESS' })
        .expect(403);
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}/status`, { status: 'CLOSED' })
        .expect(200);
    });

    it('cannot assign or delete the ticket (403)', async () => {
      await as(world, 'user1')
        .patch(`/api/tickets/${ticketId}/assignee`, {
          assignedToId: world.ids.tech1,
        })
        .expect(403);
      await as(world, 'user1').delete(`/api/tickets/${ticketId}`).expect(403);
    });
  });

  describe('technicians', () => {
    it('the assigned technician can work the ticket but cannot assign or delete', async () => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
      });

      await as(world, 'tech1')
        .patch(`/api/tickets/${id}`, { priority: 'HIGH' })
        .expect(200);
      await as(world, 'tech1')
        .patch(`/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })
        .expect(200);
      await as(world, 'tech1')
        .patch(`/api/tickets/${id}/assignee`, { assignedToId: world.ids.tech2 })
        .expect(403);
      await as(world, 'tech1').delete(`/api/tickets/${id}`).expect(403);
    });

    it('a technician who only created the ticket cannot work it', async () => {
      const id = await insertTicket(world, {
        createdBy: 'tech2',
        assignedTo: 'tech1',
      });
      await as(world, 'tech2')
        .patch(`/api/tickets/${id}`, { priority: 'HIGH' })
        .expect(403);
      await as(world, 'tech2')
        .patch(`/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })
        .expect(403);
    });
  });

  describe('mass assignment: fields the client must not control', () => {
    it('POST /tickets rejects status, creator, assignee, id and dates', async () => {
      const base = {
        title: 'Ticket legítimo',
        description: 'x',
        category: 'HARDWARE',
      };
      for (const extra of [
        { status: 'CLOSED' },
        { createdById: world.ids.admin },
        { createdBy: world.ids.admin },
        { assignedToId: world.ids.tech1 },
        { id: randomUuid },
        { resolvedAt: new Date().toISOString() },
        { deletedAt: null },
      ]) {
        await as(world, 'user1')
          .post('/api/tickets', { ...base, ...extra })
          .expect(400);
      }
      const [{ count }] = await world.admin.query(
        'SELECT count(*)::int AS count FROM tickets',
      );
      expect(count).toBe(0);
    });

    it('PATCH /tickets/:id rejects status and ownership fields', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      for (const body of [
        { status: 'CLOSED' },
        { createdById: world.ids.user2 },
        { assignedToId: world.ids.tech1 },
      ]) {
        await as(world, 'user1')
          .patch(`/api/tickets/${id}`, { title: 'ok ok', ...body })
          .expect(400);
      }
    });

    it('POST /comments rejects author and ticket overrides', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, {
          body: 'hola',
          authorId: world.ids.admin,
        })
        .expect(400);
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, {
          body: 'hola',
          ticketId: randomUuid,
        })
        .expect(400);
    });

    it('PATCH /users/:id rejects email and password changes', async () => {
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user1}`, { email: 'otro@example.com' })
        .expect(400);
      await as(world, 'admin')
        .patch(`/api/users/${world.ids.user1}`, { passwordHash: 'x' })
        .expect(400);
    });

    it('records the authenticated user as author, never one named by the client', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      const response = await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, { body: 'soy yo' })
        .expect(201);
      expect(response.body.author.id).toBe(world.ids.user1);
    });
  });

  describe('malformed identifiers', () => {
    it('rejects a non-UUID id with 400 instead of reaching the database', async () => {
      for (const id of [
        'abc',
        '1',
        "1' OR '1'='1",
        '00000000-0000-0000-0000-00000000000Z',
      ]) {
        await as(world, 'admin')
          .get(`/api/tickets/${encodeURIComponent(id)}`)
          .expect(400);
        await as(world, 'admin')
          .get(`/api/users/${encodeURIComponent(id)}`)
          .expect(400);
      }
    });

    it('answers 404 for a well-formed id that does not exist', async () => {
      await as(world, 'admin').get(`/api/tickets/${randomUuid}`).expect(404);
    });
  });

  describe('audit trail is append-only at the database level', () => {
    it('the application role cannot modify or delete status history', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      const appConnection = world.app.get(DataSource); // connected as the application role

      await expect(
        appConnection.query(
          'UPDATE ticket_status_history SET to_status = $1 WHERE ticket_id = $2',
          ['CLOSED', id],
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        appConnection.query(
          'DELETE FROM ticket_status_history WHERE ticket_id = $1',
          [id],
        ),
      ).rejects.toThrow(/permission denied/);
    });
  });
});
