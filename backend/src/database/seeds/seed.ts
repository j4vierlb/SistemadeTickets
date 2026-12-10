import { hash } from 'argon2';
import { DataSource, type EntityManager } from 'typeorm';
import { validateEnv } from '../../config/env.validation.js';
import { Comment } from '../../comments/comment.entity.js';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../../tickets/ticket.enums.js';
import { TicketStatusHistory } from '../../tickets/ticket-status-history.entity.js';
import { Ticket } from '../../tickets/ticket.entity.js';
import { Role } from '../../users/role.enum.js';
import { User } from '../../users/user.entity.js';
import { buildDataSourceOptions } from '../database.options.js';

// Development data only. Never runs in production.
if (process.env.NODE_ENV === 'production') {
  throw new Error(
    'Seeds are for development only and cannot run in production',
  );
}

const password = process.env.SEED_PASSWORD;
if (!password) {
  throw new Error('SEED_PASSWORD is required to run the seeds');
}

const env = validateEnv(process.env);
const dataSource = new DataSource(
  buildDataSourceOptions({
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    username: env.DB_APP_USER,
    password: env.DB_APP_PASSWORD,
  }),
);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FLOW = [
  TicketStatus.OPEN,
  TicketStatus.IN_PROGRESS,
  TicketStatus.RESOLVED,
  TicketStatus.CLOSED,
];

interface TicketSeed {
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  createdBy: User;
  assignedTo: User | null;
  daysAgo: number;
  resolutionHours?: number;
}

async function createTicket(manager: EntityManager, seed: TicketSeed) {
  const createdAt = new Date(Date.now() - seed.daysAgo * DAY);
  const reached = FLOW.indexOf(seed.status);
  const resolved = reached >= FLOW.indexOf(TicketStatus.RESOLVED);
  const resolvedAt = resolved
    ? new Date(createdAt.getTime() + (seed.resolutionHours ?? 4) * HOUR)
    : null;

  const ticket = await manager.save(Ticket, {
    title: seed.title,
    description: seed.description,
    category: seed.category,
    priority: seed.priority,
    status: seed.status,
    createdById: seed.createdBy.id,
    assignedToId: seed.assignedTo?.id ?? null,
    createdAt,
    resolvedAt,
  });

  const actor = (index: number) =>
    index === 0 || !seed.assignedTo ? seed.createdBy : seed.assignedTo;
  const history = FLOW.slice(0, reached + 1).map((status, index) => ({
    ticketId: ticket.id,
    fromStatus: index === 0 ? null : FLOW[index - 1],
    toStatus: status,
    changedById: actor(index).id,
    changedAt:
      index === 0
        ? createdAt
        : new Date(
            createdAt.getTime() +
              (index / reached) * (seed.resolutionHours ?? 4) * HOUR,
          ),
  }));
  await manager.save(TicketStatusHistory, history);
  return ticket;
}

await dataSource.initialize();
try {
  await dataSource.transaction(async (manager) => {
    if (
      await manager.exists(User, { where: { email: 'admin@helpdesk.local' } })
    ) {
      console.log('Seed skipped: data already present');
      return;
    }

    const passwordHash = await hash(password);
    const [admin, tech1, tech2, user1, user2] = await manager.save(
      User,
      [
        ['admin@helpdesk.local', 'Ana Administradora', Role.ADMIN],
        ['tecnico1@helpdesk.local', 'Pedro Técnico', Role.TECHNICIAN],
        ['tecnico2@helpdesk.local', 'Carla Técnica', Role.TECHNICIAN],
        ['usuario1@helpdesk.local', 'María Usuaria', Role.USER],
        ['usuario2@helpdesk.local', 'Luis Usuario', Role.USER],
      ].map(([email, fullName, role]) => ({
        email,
        fullName,
        role: role as Role,
        passwordHash,
      })),
    );
    if (!admin || !tech1 || !tech2 || !user1 || !user2) {
      throw new Error('Seed users were not created');
    }

    const t = (seed: TicketSeed) => createTicket(manager, seed);
    const printer = await t({
      title: 'Impresora del 2º piso no imprime',
      description: 'Muestra error de conexión desde esta mañana.',
      category: TicketCategory.HARDWARE,
      priority: TicketPriority.MEDIUM,
      status: TicketStatus.IN_PROGRESS,
      createdBy: user1,
      assignedTo: tech1,
      daysAgo: 1,
    });
    await t({
      title: 'No puedo acceder al VPN',
      description: 'La conexión falla con credenciales inválidas.',
      category: TicketCategory.NETWORK,
      priority: TicketPriority.HIGH,
      status: TicketStatus.RESOLVED,
      createdBy: user1,
      assignedTo: tech2,
      daysAgo: 3,
      resolutionHours: 6,
    });
    await t({
      title: 'Solicitud de instalación de Office',
      description: 'Necesito Office en el equipo nuevo.',
      category: TicketCategory.SOFTWARE,
      priority: TicketPriority.LOW,
      status: TicketStatus.CLOSED,
      createdBy: user2,
      assignedTo: tech1,
      daysAgo: 7,
      resolutionHours: 24,
    });
    await t({
      title: 'Cuenta bloqueada tras cambio de contraseña',
      description: 'No puedo ingresar a mi correo corporativo.',
      category: TicketCategory.ACCOUNTS,
      priority: TicketPriority.CRITICAL,
      status: TicketStatus.OPEN,
      createdBy: user2,
      assignedTo: null,
      daysAgo: 0,
    });
    await t({
      title: 'Monitor con parpadeo',
      description: 'El monitor secundario parpadea cada pocos minutos.',
      category: TicketCategory.HARDWARE,
      priority: TicketPriority.LOW,
      status: TicketStatus.OPEN,
      createdBy: user1,
      assignedTo: null,
      daysAgo: 2,
    });
    await t({
      title: 'Wi-Fi lento en sala de reuniones',
      description: 'La señal cae durante las videollamadas.',
      category: TicketCategory.NETWORK,
      priority: TicketPriority.HIGH,
      status: TicketStatus.CLOSED,
      createdBy: user2,
      assignedTo: tech2,
      daysAgo: 10,
      resolutionHours: 48,
    });

    await manager.save(Comment, [
      {
        ticketId: printer.id,
        authorId: tech1.id,
        body: 'Voy a revisar el cable de red de la impresora.',
      },
      {
        ticketId: printer.id,
        authorId: user1.id,
        body: 'Gracias. Ya probé reiniciarla y sigue igual.',
      },
    ]);
    // `admin` only needs to exist as a login; no tickets of their own.
    console.log(`Seed completed: 5 users (admin id ${admin.id}), 6 tickets`);
  });
} finally {
  await dataSource.destroy();
}
