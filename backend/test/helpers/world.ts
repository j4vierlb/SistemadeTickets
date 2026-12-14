import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../src/tickets/ticket.enums.js';
import { Role } from '../../src/users/role.enum.js';
import {
  TEST_PASSWORD,
  createTestApp,
  createUser,
  openAdminConnection,
  resetDatabase,
} from './test-app.js';

export type Person = 'admin' | 'tech1' | 'tech2' | 'user1' | 'user2';

const ROLES: Record<Person, Role> = {
  admin: Role.ADMIN,
  tech1: Role.TECHNICIAN,
  tech2: Role.TECHNICIAN,
  user1: Role.USER,
  user2: Role.USER,
};

export interface World {
  app: NestExpressApplication;
  admin: DataSource;
  ids: Record<Person, string>;
  tokens: Record<Person, string>;
}

/** Boots the app with five known people (one ADMIN, two TECHNICIANs, two USERs), each already logged in. */
export async function setupWorld(): Promise<World> {
  const admin = await openAdminConnection();
  const app = await createTestApp();
  await resetDatabase(admin);

  const ids = {} as Record<Person, string>;
  const tokens = {} as Record<Person, string>;
  for (const person of Object.keys(ROLES) as Person[]) {
    const email = `${person}@example.com`;
    ids[person] = await createUser(admin, {
      email,
      role: ROLES[person],
      fullName: `Persona ${person}`,
    });
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(200);
    tokens[person] = login.body.accessToken;
  }
  return { app, admin, ids, tokens };
}

export async function teardownWorld(world: World): Promise<void> {
  await world.app.close();
  await world.admin.destroy();
}

/** Clears ticket data between tests but keeps the people (and their tokens). */
export async function resetTickets(world: World): Promise<void> {
  await world.admin.query(
    'TRUNCATE comments, ticket_status_history, tickets CASCADE',
  );
}

/** HTTP client acting as one person, or as nobody (`null`) to test unauthenticated access. */
export function as(world: World, who: Person | null) {
  const server = world.app.getHttpServer();
  const auth = (test: request.Test) =>
    who ? test.set('Authorization', `Bearer ${world.tokens[who]}`) : test;
  return {
    get: (url: string) => auth(request(server).get(url)),
    post: (url: string, body?: object) =>
      auth(request(server).post(url).send(body)),
    patch: (url: string, body?: object) =>
      auth(request(server).patch(url).send(body)),
    put: (url: string, body?: object) =>
      auth(request(server).put(url).send(body)),
    delete: (url: string) => auth(request(server).delete(url)),
  };
}

export interface TicketSeed {
  title?: string;
  description?: string;
  category?: TicketCategory;
  priority?: TicketPriority;
  status?: TicketStatus;
  createdBy: Person;
  assignedTo?: Person | null;
  createdAt?: Date;
  resolvedAt?: Date | null;
}

/** Inserts a ticket directly in the database (with its creation history row) to set up any state quickly. */
export async function insertTicket(
  world: World,
  seed: TicketSeed,
): Promise<string> {
  const rows: Array<{ id: string }> = await world.admin.query(
    `INSERT INTO tickets
       (title, description, category, priority, status, created_by, assigned_to, created_at, resolved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()), $9)
     RETURNING id`,
    [
      seed.title ?? 'Ticket de prueba',
      seed.description ?? 'Descripción de prueba',
      seed.category ?? TicketCategory.SOFTWARE,
      seed.priority ?? TicketPriority.MEDIUM,
      seed.status ?? TicketStatus.OPEN,
      world.ids[seed.createdBy],
      seed.assignedTo ? world.ids[seed.assignedTo] : null,
      seed.createdAt ?? null,
      seed.resolvedAt ?? null,
    ],
  );
  const id = rows[0]!.id;
  await world.admin.query(
    `INSERT INTO ticket_status_history (ticket_id, from_status, to_status, changed_by)
     VALUES ($1, NULL, 'OPEN', $2)`,
    [id, world.ids[seed.createdBy]],
  );
  return id;
}

export const randomUuid = '3f1c1e1e-9c0e-4b8e-8a53-2f0f6f3a9d11';
