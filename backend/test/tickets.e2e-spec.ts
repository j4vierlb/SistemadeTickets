import { Role } from '../src/users/role.enum.js';
import { TicketsService } from '../src/tickets/tickets.service.js';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../src/tickets/ticket.enums.js';
import {
  type World,
  as,
  insertTicket,
  randomUuid,
  resetTickets,
  setupWorld,
  teardownWorld,
} from './helpers/world.js';

describe('Tickets (e2e)', () => {
  let world: World;

  beforeAll(async () => {
    world = await setupWorld();
  });
  afterAll(() => teardownWorld(world));
  beforeEach(() => resetTickets(world));

  const valid = {
    title: 'La impresora no imprime',
    description: 'Muestra un error desde la mañana',
    category: 'HARDWARE',
  };

  describe('POST /api/tickets', () => {
    it('creates an OPEN ticket owned by the caller, with MEDIUM priority by default', async () => {
      const response = await as(world, 'user1')
        .post('/api/tickets', valid)
        .expect(201);

      expect(response.body).toMatchObject({
        title: valid.title,
        status: 'OPEN',
        priority: 'MEDIUM',
        category: 'HARDWARE',
        createdBy: { id: world.ids.user1 },
        assignedTo: null,
        resolvedAt: null,
      });
    });

    it('never exposes emails or password hashes of the people involved', async () => {
      const created = await as(world, 'user1')
        .post('/api/tickets', valid)
        .expect(201);
      await as(world, 'admin')
        .patch(`/api/tickets/${created.body.id}/assignee`, {
          assignedToId: world.ids.tech1,
        })
        .expect(200);

      const detail = await as(world, 'user1')
        .get(`/api/tickets/${created.body.id}`)
        .expect(200);
      expect(JSON.stringify(detail.body)).not.toMatch(
        /email|password|hash|@example/i,
      );
    });

    it('writes the creation row in the status history', async () => {
      const { body } = await as(world, 'user1')
        .post('/api/tickets', valid)
        .expect(201);
      const history = await as(world, 'user1')
        .get(`/api/tickets/${body.id}/history`)
        .expect(200);

      expect(history.body).toHaveLength(1);
      expect(history.body[0]).toMatchObject({
        fromStatus: null,
        toStatus: 'OPEN',
        changedBy: { id: world.ids.user1 },
      });
    });

    it.each([
      ['a title that is too short', { title: 'ab' }],
      ['a title that is too long', { title: 'x'.repeat(151) }],
      ['a blank title', { title: '   ' }],
      ['an empty description', { description: '' }],
      ['an unknown category', { category: 'FOO' }],
      ['an unknown priority', { priority: 'URGENT' }],
      ['a non-string title', { title: { $gt: '' } }],
    ])('rejects %s', async (_label, override) => {
      await as(world, 'user1')
        .post('/api/tickets', { ...valid, ...override })
        .expect(400);
    });

    it('trims the text fields', async () => {
      const { body } = await as(world, 'user1')
        .post('/api/tickets', { ...valid, title: '  Con espacios  ' })
        .expect(201);
      expect(body.title).toBe('Con espacios');
    });

    it("stores HTML as plain text (output escaping is the frontend's job)", async () => {
      const { body } = await as(world, 'user1')
        .post('/api/tickets', { ...valid, title: '<script>alert(1)</script>' })
        .expect(201);
      expect(body.title).toBe('<script>alert(1)</script>');
    });
  });

  describe('status workflow', () => {
    it('walks the whole lifecycle and records every step', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      const status = (who: 'admin' | 'tech1' | 'user1', value: TicketStatus) =>
        as(world, who).patch(`/api/tickets/${id}/status`, { status: value });

      await as(world, 'admin')
        .patch(`/api/tickets/${id}/assignee`, { assignedToId: world.ids.tech1 })
        .expect(200);
      await status('tech1', TicketStatus.IN_PROGRESS).expect(200);
      const resolved = await status('tech1', TicketStatus.RESOLVED).expect(200);
      expect(resolved.body.resolvedAt).toEqual(expect.any(String));

      const reopened = await status('tech1', TicketStatus.IN_PROGRESS).expect(
        200,
      );
      expect(reopened.body.resolvedAt).toBeNull(); // reopening clears the resolution time

      await status('tech1', TicketStatus.RESOLVED).expect(200);
      const closed = await status('user1', TicketStatus.CLOSED).expect(200);
      expect(closed.body).toMatchObject({
        status: 'CLOSED',
        resolvedAt: expect.any(String),
      });

      const history = await as(world, 'admin')
        .get(`/api/tickets/${id}/history`)
        .expect(200);
      expect(
        history.body.map(
          (h: { fromStatus: string | null; toStatus: string }) => [
            h.fromStatus,
            h.toStatus,
          ],
        ),
      ).toEqual([
        [null, 'OPEN'],
        ['OPEN', 'IN_PROGRESS'],
        ['IN_PROGRESS', 'RESOLVED'],
        ['RESOLVED', 'IN_PROGRESS'],
        ['IN_PROGRESS', 'RESOLVED'],
        ['RESOLVED', 'CLOSED'],
      ]);
      expect(history.body[5].changedBy.id).toBe(world.ids.user1);
    });

    it.each([
      [TicketStatus.OPEN, TicketStatus.RESOLVED],
      [TicketStatus.OPEN, TicketStatus.CLOSED],
      [TicketStatus.OPEN, TicketStatus.OPEN],
      [TicketStatus.IN_PROGRESS, TicketStatus.OPEN],
      [TicketStatus.IN_PROGRESS, TicketStatus.CLOSED],
      [TicketStatus.RESOLVED, TicketStatus.OPEN],
      [TicketStatus.CLOSED, TicketStatus.IN_PROGRESS],
      [TicketStatus.CLOSED, TicketStatus.OPEN],
    ])('rejects %s → %s with 409 and leaves no history', async (from, to) => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: from,
      });
      await as(world, 'admin')
        .patch(`/api/tickets/${id}/status`, { status: to })
        .expect(409);

      const [{ count }] = await world.admin.query(
        'SELECT count(*)::int AS count FROM ticket_status_history WHERE ticket_id = $1',
        [id],
      );
      expect(count).toBe(1); // only the creation row
    });

    it('will not start work on a ticket nobody is assigned to', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      const response = await as(world, 'admin')
        .patch(`/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })
        .expect(409);
      expect(response.body.message).toMatch(/Asigna el ticket/);
    });

    it('rejects an unknown status', async () => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
      });
      await as(world, 'admin')
        .patch(`/api/tickets/${id}/status`, { status: 'DONE' })
        .expect(400);
      await as(world, 'admin')
        .patch(`/api/tickets/${id}/status`, {})
        .expect(400);
    });

    it('refuses a change based on a stale read instead of overwriting newer state', async () => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.IN_PROGRESS,
      });
      const service = world.app.get(TicketsService);
      const admin = {
        id: world.ids.admin,
        email: '',
        fullName: '',
        role: Role.ADMIN,
      };

      // Request A reads the ticket (IN_PROGRESS)...
      const staleRead = await service.findAccessible(id, admin);
      // ...request B resolves it first...
      await world.admin.query(
        "UPDATE tickets SET status = 'RESOLVED', resolved_at = now() WHERE id = $1",
        [id],
      );
      // ...and A then acts on what it read. The conditional UPDATE must match nothing.
      vi.spyOn(service, 'findAccessible').mockResolvedValueOnce(staleRead);
      await expect(
        service.changeStatus(id, TicketStatus.RESOLVED, admin),
      ).rejects.toThrow(/cambió mientras lo editabas/);

      const [{ count }] = await world.admin.query(
        'SELECT count(*)::int AS count FROM ticket_status_history WHERE ticket_id = $1',
        [id],
      );
      expect(count).toBe(1); // no history row for the rejected change
    });

    it('lets only one of two simultaneous changes win, with a single history row', async () => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.IN_PROGRESS,
      });
      const responses = await Promise.all([
        as(world, 'tech1').patch(`/api/tickets/${id}/status`, {
          status: 'RESOLVED',
        }),
        as(world, 'admin').patch(`/api/tickets/${id}/status`, {
          status: 'RESOLVED',
        }),
      ]);

      expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const [{ count }] = await world.admin.query(
        'SELECT count(*)::int AS count FROM ticket_status_history WHERE ticket_id = $1',
        [id],
      );
      expect(count).toBe(2);
    });
  });

  describe('closed tickets are frozen', () => {
    let id: string;
    beforeEach(async () => {
      id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
        status: TicketStatus.CLOSED,
        resolvedAt: new Date(),
      });
    });

    it('cannot be edited, reassigned or commented on', async () => {
      await as(world, 'admin')
        .patch(`/api/tickets/${id}`, { title: 'Nuevo título' })
        .expect(409);
      await as(world, 'admin')
        .patch(`/api/tickets/${id}/assignee`, { assignedToId: world.ids.tech2 })
        .expect(409);
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, { body: 'hola' })
        .expect(409);
    });

    it('can still be read, with its history and comments', async () => {
      await as(world, 'user1').get(`/api/tickets/${id}`).expect(200);
      await as(world, 'user1').get(`/api/tickets/${id}/history`).expect(200);
      await as(world, 'user1').get(`/api/tickets/${id}/comments`).expect(200);
    });
  });

  describe('PATCH /api/tickets/:id', () => {
    it('requires at least one field', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      await as(world, 'user1').patch(`/api/tickets/${id}`, {}).expect(400);
    });

    it('lets an admin reclassify any ticket', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      const { body } = await as(world, 'admin')
        .patch(`/api/tickets/${id}`, {
          priority: 'CRITICAL',
          category: 'NETWORK',
        })
        .expect(200);
      expect(body).toMatchObject({ priority: 'CRITICAL', category: 'NETWORK' });
    });
  });

  describe('PATCH /api/tickets/:id/assignee', () => {
    let id: string;
    beforeEach(async () => {
      id = await insertTicket(world, { createdBy: 'user1' });
    });
    const assign = (assignedToId: unknown) =>
      as(world, 'admin').patch(`/api/tickets/${id}/assignee`, { assignedToId });

    it('assigns an active technician', async () => {
      const { body } = await assign(world.ids.tech1).expect(200);
      expect(body.assignedTo).toEqual({
        id: world.ids.tech1,
        fullName: 'Persona tech1',
      });
    });

    it.each([
      ['a regular user', () => world.ids.user2],
      ['an admin', () => world.ids.admin],
      ['an id that does not exist', () => randomUuid],
    ])('refuses %s as assignee (400)', async (_label, who) => {
      await assign(who()).expect(400);
    });

    it('refuses a deactivated technician', async () => {
      await world.admin.query(
        'UPDATE users SET is_active = false WHERE id = $1',
        [world.ids.tech2],
      );
      await assign(world.ids.tech2).expect(400);
      await world.admin.query(
        'UPDATE users SET is_active = true WHERE id = $1',
        [world.ids.tech2],
      );
    });

    it('requires the field and a valid UUID', async () => {
      await as(world, 'admin')
        .patch(`/api/tickets/${id}/assignee`, {})
        .expect(400);
      await assign('not-a-uuid').expect(400);
      await assign(123).expect(400);
    });

    it('removes the assignment only while the ticket is open', async () => {
      await assign(world.ids.tech1).expect(200);
      await assign(null).expect(200);

      await assign(world.ids.tech1).expect(200);
      await as(world, 'tech1')
        .patch(`/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })
        .expect(200);
      await assign(null).expect(409);
    });
  });

  describe('DELETE /api/tickets/:id (soft delete)', () => {
    it('hides the ticket everywhere but keeps the row', async () => {
      const id = await insertTicket(world, { createdBy: 'user1' });
      await as(world, 'admin').delete(`/api/tickets/${id}`).expect(204);

      await as(world, 'user1').get(`/api/tickets/${id}`).expect(404);
      await as(world, 'admin').get(`/api/tickets/${id}`).expect(404);
      await as(world, 'user1').get(`/api/tickets/${id}/comments`).expect(404);
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, { body: 'hola' })
        .expect(404);
      expect(
        (await as(world, 'admin').get('/api/tickets').expect(200)).body.total,
      ).toBe(0);

      const [row] = await world.admin.query(
        'SELECT deleted_at FROM tickets WHERE id = $1',
        [id],
      );
      expect(row.deleted_at).not.toBeNull();
    });

    it('cannot be deleted twice, and cannot be modified once deleted', async () => {
      const id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
      });
      await as(world, 'admin').delete(`/api/tickets/${id}`).expect(204);
      await as(world, 'admin').delete(`/api/tickets/${id}`).expect(404);
      await as(world, 'tech1')
        .patch(`/api/tickets/${id}/status`, { status: 'IN_PROGRESS' })
        .expect(404);
    });
  });

  describe('GET /api/tickets: pagination, filters, search and sort', () => {
    beforeEach(async () => {
      for (let i = 1; i <= 25; i++) {
        await insertTicket(world, {
          createdBy: 'user1',
          title: `Ticket número ${String(i).padStart(2, '0')}`,
          createdAt: new Date(Date.now() - i * 60_000),
        });
      }
    });
    const list = (query = '') => as(world, 'admin').get(`/api/tickets${query}`);

    it('paginates with total, defaulting to 20 per page', async () => {
      const first = await list().expect(200);
      expect(first.body).toMatchObject({ total: 25, page: 1, limit: 20 });
      expect(first.body.items).toHaveLength(20);

      const second = await list('?page=2').expect(200);
      expect(second.body.items).toHaveLength(5);
    });

    it('never repeats or skips a ticket across pages', async () => {
      const seen: string[] = [];
      for (const page of [1, 2, 3]) {
        const { body } = await list(`?limit=10&page=${page}`).expect(200);
        seen.push(...body.items.map((t: { id: string }) => t.id));
      }
      expect(seen).toHaveLength(25);
      expect(new Set(seen).size).toBe(25);
    });

    it('orders by newest first by default and by oldest with sort=createdAt', async () => {
      const newest = (await list('?limit=1').expect(200)).body.items[0];
      const oldest = (await list('?limit=1&sort=createdAt').expect(200)).body
        .items[0];
      expect(newest.title).toBe('Ticket número 01');
      expect(oldest.title).toBe('Ticket número 25');
    });

    it.each([
      'page=0',
      'page=-1',
      'page=abc',
      'limit=0',
      'limit=101',
      'limit=1e3',
    ])('rejects %s', async (query) => {
      await list(`?${query}`).expect(400);
    });

    it('rejects unknown query parameters and unsafe sort values', async () => {
      await list('?role=ADMIN').expect(400);
      await list('?sort=title').expect(400);
      await list('?sort=createdAt;DROP TABLE tickets').expect(400);
      await list('?status=NOPE').expect(400);
      await list('?assignedTo=not-a-uuid').expect(400);
    });

    it('filters by status, priority, category and assignee', async () => {
      await insertTicket(world, {
        createdBy: 'user2',
        assignedTo: 'tech1',
        status: TicketStatus.IN_PROGRESS,
        priority: TicketPriority.CRITICAL,
        category: TicketCategory.NETWORK,
        title: 'El único especial',
      });

      for (const query of [
        '?status=IN_PROGRESS',
        '?priority=CRITICAL',
        '?category=NETWORK',
        `?assignedTo=${world.ids.tech1}`,
        '?status=IN_PROGRESS&priority=CRITICAL&category=NETWORK',
      ]) {
        const { body } = await list(query).expect(200);
        expect(body.total, query).toBe(1);
        expect(body.items[0].title).toBe('El único especial');
      }
      expect((await list('?unassigned=true').expect(200)).body.total).toBe(25);
    });

    it('searches title and description without regard to case', async () => {
      await insertTicket(world, {
        createdBy: 'user1',
        title: 'Otro asunto',
        description: 'Falla la VPN corporativa',
      });
      expect((await list('?q=vpn').expect(200)).body.total).toBe(1);
      expect((await list('?q=NÚMERO 07').expect(200)).body.total).toBe(1);
      expect((await list('?q=no-existe-xyz').expect(200)).body.total).toBe(0);
    });

    it('treats % and _ in the search as plain characters, not wildcards', async () => {
      await insertTicket(world, {
        createdBy: 'user1',
        title: 'Descuento del 50% hoy',
      });
      await insertTicket(world, {
        createdBy: 'user1',
        title: 'archivo_con_guion',
      });

      expect((await list('?q=%25').expect(200)).body.total).toBe(1);
      expect((await list('?q=_').expect(200)).body.total).toBe(1);
    });

    it('is not vulnerable to SQL injection through the search text', async () => {
      for (const q of [
        "' OR 1=1 --",
        "'; DROP TABLE tickets; --",
        '" OR ""="',
        '\\',
      ]) {
        const { body } = await list(`?q=${encodeURIComponent(q)}`).expect(200);
        expect(body.total, q).toBe(0);
      }
      expect((await list().expect(200)).body.total).toBe(25); // the table is intact
    });

    it('sorts priority by importance, not alphabetically', async () => {
      await resetTickets(world);
      for (const priority of [
        TicketPriority.LOW,
        TicketPriority.CRITICAL,
        TicketPriority.MEDIUM,
        TicketPriority.HIGH,
      ]) {
        await insertTicket(world, { createdBy: 'user1', priority });
      }
      const order = async (sort: string) =>
        (await list(`?sort=${sort}`).expect(200)).body.items.map(
          (t: { priority: string }) => t.priority,
        );

      expect(await order('-priority')).toEqual([
        'CRITICAL',
        'HIGH',
        'MEDIUM',
        'LOW',
      ]);
      expect(await order('priority')).toEqual([
        'LOW',
        'MEDIUM',
        'HIGH',
        'CRITICAL',
      ]);
    });
  });

  describe('comments', () => {
    let id: string;
    beforeEach(async () => {
      id = await insertTicket(world, {
        createdBy: 'user1',
        assignedTo: 'tech1',
      });
    });

    it('lets the creator, the assigned technician and an admin take part, in order', async () => {
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, { body: 'Primero' })
        .expect(201);
      await as(world, 'tech1')
        .post(`/api/tickets/${id}/comments`, { body: 'Segundo' })
        .expect(201);
      await as(world, 'admin')
        .post(`/api/tickets/${id}/comments`, { body: 'Tercero' })
        .expect(201);

      const { body } = await as(world, 'user1')
        .get(`/api/tickets/${id}/comments`)
        .expect(200);
      expect(body.map((c: { body: string }) => c.body)).toEqual([
        'Primero',
        'Segundo',
        'Tercero',
      ]);
      expect(body[1].author).toEqual({
        id: world.ids.tech1,
        fullName: 'Persona tech1',
        role: 'TECHNICIAN',
      });
      expect(JSON.stringify(body)).not.toMatch(/email|hash/i);
    });

    it.each([
      ['empty', ''],
      ['blank', '   '],
      ['too long', 'x'.repeat(2001)],
      ['not a string', { $ne: 1 }],
    ])('rejects a comment that is %s', async (_label, body) => {
      await as(world, 'user1')
        .post(`/api/tickets/${id}/comments`, { body })
        .expect(400);
    });
  });
});
