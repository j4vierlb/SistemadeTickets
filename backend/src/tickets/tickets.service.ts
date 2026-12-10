import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  IsNull,
  Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import type { AuthUser } from '../common/auth-user.js';
import type { Page } from '../common/dto/pagination-query.dto.js';
import { containsPattern } from '../common/like.js';
import { Role } from '../users/role.enum.js';
import { UsersService } from '../users/users.service.js';
import type { AssignTicketDto } from './dto/assign-ticket.dto.js';
import type { CreateTicketDto } from './dto/create-ticket.dto.js';
import type { ListTicketsQueryDto } from './dto/list-tickets-query.dto.js';
import type { UpdateTicketDto } from './dto/update-ticket.dto.js';
import { canManage, isCreator } from './ticket-access.js';
import { TicketStatusHistory } from './ticket-status-history.entity.js';
import { canTransition } from './ticket-workflow.js';
import { Ticket } from './ticket.entity.js';
import { TicketPriority, TicketStatus } from './ticket.enums.js';

interface PersonRef {
  id: string;
  fullName: string;
}

export interface TicketView {
  id: string;
  title: string;
  description: string;
  category: Ticket['category'];
  priority: Ticket['priority'];
  status: Ticket['status'];
  createdBy: PersonRef;
  assignedTo: PersonRef | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

export interface HistoryEntryView {
  id: string;
  fromStatus: TicketStatus | null;
  toStatus: TicketStatus;
  changedBy: PersonRef;
  changedAt: Date;
}

const PRIORITY_RANK = `CASE t.priority WHEN 'CRITICAL' THEN 4 WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END`;

const person = (user: { id: string; fullName: string }): PersonRef => ({
  id: user.id,
  fullName: user.fullName,
});

function toView(ticket: Ticket): TicketView {
  return {
    id: ticket.id,
    title: ticket.title,
    description: ticket.description,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    createdBy: person(ticket.createdBy),
    assignedTo: ticket.assignedTo ? person(ticket.assignedTo) : null,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    resolvedAt: ticket.resolvedAt,
  };
}

@Injectable()
export class TicketsService {
  private readonly audit = new Logger('Audit');

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(TicketStatusHistory)
    private readonly history: Repository<TicketStatusHistory>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly users: UsersService,
  ) {}

  async create(dto: CreateTicketDto, user: AuthUser): Promise<TicketView> {
    const id = await this.dataSource.transaction(async (manager) => {
      const ticket = await manager.save(
        Ticket,
        manager.create(Ticket, {
          title: dto.title,
          description: dto.description,
          category: dto.category,
          priority: dto.priority ?? TicketPriority.MEDIUM,
          status: TicketStatus.OPEN,
          createdById: user.id, // always the caller, never taken from the request
          assignedToId: null,
        }),
      );
      await manager.insert(TicketStatusHistory, {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: TicketStatus.OPEN,
        changedById: user.id,
      });
      return ticket.id;
    });
    return this.getOne(id, user);
  }

  async list(
    query: ListTicketsQueryDto,
    user: AuthUser,
  ): Promise<Page<TicketView>> {
    const qb = this.scopedQuery(user);

    if (query.status)
      qb.andWhere('t.status = :status', { status: query.status });
    if (query.priority) {
      qb.andWhere('t.priority = :priority', { priority: query.priority });
    }
    if (query.category) {
      qb.andWhere('t.category = :category', { category: query.category });
    }
    if (query.assignedTo) {
      qb.andWhere('t.assignedToId = :assignedTo', {
        assignedTo: query.assignedTo,
      });
    }
    if (query.unassigned) qb.andWhere('t.assignedToId IS NULL');
    if (query.q) {
      qb.andWhere('(t.title ILIKE :q OR t.description ILIKE :q)', {
        q: containsPattern(query.q),
      });
    }

    this.applySort(qb, query.sort);
    const [items, total] = await qb
      .offset((query.page - 1) * query.limit)
      .limit(query.limit)
      .getManyAndCount();

    return {
      items: items.map(toView),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getOne(id: string, user: AuthUser): Promise<TicketView> {
    return toView(await this.findAccessible(id, user));
  }

  /**
   * Loads a ticket only if the user may see it. The ownership rule is part of the
   * query, so someone else's ticket is simply "not found": the answer is the same
   * as for an id that does not exist, and nothing is revealed about it.
   */
  async findAccessible(id: string, user: AuthUser): Promise<Ticket> {
    const ticket = await this.scopedQuery(user)
      .andWhere('t.id = :id', { id })
      .getOne();
    if (!ticket) throw new NotFoundException('Ticket no encontrado');
    return ticket;
  }

  async update(
    id: string,
    dto: UpdateTicketDto,
    user: AuthUser,
  ): Promise<TicketView> {
    const ticket = await this.findAccessible(id, user);

    const patch: Partial<
      Pick<Ticket, 'title' | 'description' | 'category' | 'priority'>
    > = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.category !== undefined) patch.category = dto.category;
    if (dto.priority !== undefined) patch.priority = dto.priority;
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('Indica al menos un campo para modificar');
    }

    const manages = canManage(user, ticket);
    if (!manages) {
      // The creator may only fix title and description, and only while the ticket is open.
      if (!isCreator(user, ticket)) this.deny(user, id, 'UPDATE_TICKET');
      if (patch.category !== undefined || patch.priority !== undefined) {
        this.deny(user, id, 'UPDATE_TICKET_CLASSIFICATION');
      }
    }
    if (ticket.status === TicketStatus.CLOSED) {
      throw new ConflictException('Un ticket cerrado no se puede modificar');
    }
    if (!manages && ticket.status !== TicketStatus.OPEN) {
      throw new ConflictException(
        'Solo puedes editar tu ticket mientras está abierto',
      );
    }

    // Conditional on the status we just read: if it changed meanwhile, the update matches nothing.
    const result = await this.tickets.update(
      { id, status: ticket.status, deletedAt: IsNull() },
      patch,
    );
    if (result.affected !== 1) throw this.staleTicket();
    return this.getOne(id, user);
  }

  async changeStatus(
    id: string,
    to: TicketStatus,
    user: AuthUser,
  ): Promise<TicketView> {
    const ticket = await this.findAccessible(id, user);
    const from = ticket.status;

    // The creator can only confirm the resolution by closing; everything else needs to manage the ticket.
    const mayClose = isCreator(user, ticket) && to === TicketStatus.CLOSED;
    if (!canManage(user, ticket) && !mayClose) {
      this.deny(user, id, 'CHANGE_STATUS');
    }
    if (!canTransition(from, to)) {
      throw new ConflictException(`No se puede pasar de ${from} a ${to}`);
    }
    if (to === TicketStatus.IN_PROGRESS && !ticket.assignedToId) {
      throw new ConflictException(
        'Asigna el ticket a un técnico antes de iniciarlo',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const result = await manager.update(
        Ticket,
        { id, status: from, deletedAt: IsNull() },
        {
          status: to,
          // resolved_at feeds the "average resolution time" metric; reopening clears it.
          ...(to === TicketStatus.RESOLVED && { resolvedAt: new Date() }),
          ...(to === TicketStatus.IN_PROGRESS && { resolvedAt: null }),
        },
      );
      if (result.affected !== 1) throw this.staleTicket();
      await manager.insert(TicketStatusHistory, {
        ticketId: id,
        fromStatus: from,
        toStatus: to,
        changedById: user.id,
      });
    });
    return this.getOne(id, user);
  }

  /** ADMIN only (enforced by the route). */
  async assign(
    id: string,
    dto: AssignTicketDto,
    user: AuthUser,
  ): Promise<TicketView> {
    const ticket = await this.findAccessible(id, user);
    if (ticket.status === TicketStatus.CLOSED) {
      throw new ConflictException('Un ticket cerrado no se puede reasignar');
    }

    if (dto.assignedToId === null) {
      if (ticket.status !== TicketStatus.OPEN) {
        throw new ConflictException(
          'Solo se puede quitar la asignación de un ticket abierto',
        );
      }
    } else {
      const technician = await this.users.findActiveById(dto.assignedToId);
      if (!technician || technician.role !== Role.TECHNICIAN) {
        throw new BadRequestException(
          'El usuario indicado no es un técnico activo',
        );
      }
    }

    const result = await this.tickets.update(
      { id, status: ticket.status, deletedAt: IsNull() },
      { assignedToId: dto.assignedToId },
    );
    if (result.affected !== 1) throw this.staleTicket();

    this.audit.log({
      event: 'TICKET_ASSIGNED',
      actorId: user.id,
      ticketId: id,
      assignedToId: dto.assignedToId,
    });
    return this.getOne(id, user);
  }

  /** Soft delete. ADMIN only (enforced by the route). */
  async remove(id: string, user: AuthUser): Promise<void> {
    await this.findAccessible(id, user);
    await this.tickets.softDelete({ id });
    this.audit.log({ event: 'TICKET_DELETED', actorId: user.id, ticketId: id });
  }

  async getHistory(id: string, user: AuthUser): Promise<HistoryEntryView[]> {
    await this.findAccessible(id, user);
    const rows = await this.history
      .createQueryBuilder('h')
      .leftJoin('h.changedBy', 'u')
      .addSelect(['u.id', 'u.fullName'])
      .where('h.ticketId = :id', { id })
      .orderBy('h.changedAt', 'ASC')
      .addOrderBy('h.id', 'ASC')
      .getMany();
    return rows.map((row) => ({
      id: row.id,
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      changedBy: person(row.changedBy),
      changedAt: row.changedAt,
    }));
  }

  /**
   * Base query for every read: joins the people involved (only id and name, never
   * the email or the hash) and, for anyone who is not ADMIN, restricts it to
   * tickets they created or are assigned to. Soft-deleted tickets are excluded
   * automatically.
   */
  private scopedQuery(user: AuthUser): SelectQueryBuilder<Ticket> {
    const qb = this.tickets
      .createQueryBuilder('t')
      .leftJoin('t.createdBy', 'creator')
      .addSelect(['creator.id', 'creator.fullName'])
      .leftJoin('t.assignedTo', 'assignee')
      .addSelect(['assignee.id', 'assignee.fullName']);
    if (user.role !== Role.ADMIN) {
      qb.andWhere(
        '(t.createdById = :scopeUser OR t.assignedToId = :scopeUser)',
        {
          scopeUser: user.id,
        },
      );
    }
    return qb;
  }

  private applySort(
    qb: SelectQueryBuilder<Ticket>,
    sort: ListTicketsQueryDto['sort'],
  ): void {
    const direction = sort.startsWith('-') ? 'DESC' : 'ASC';
    const key = sort.replace(/^-/, '');
    if (key === 'priority') {
      // Semantic order (CRITICAL first when descending), not alphabetical.
      qb.addSelect(PRIORITY_RANK, 'priority_rank').orderBy(
        'priority_rank',
        direction,
      );
      qb.addOrderBy('t.createdAt', 'DESC');
    } else {
      qb.orderBy(
        key === 'updatedAt' ? 't.updatedAt' : 't.createdAt',
        direction,
      );
    }
    qb.addOrderBy('t.id', 'ASC'); // deterministic order so pages never overlap
  }

  private deny(user: AuthUser, ticketId: string, action: string): never {
    this.audit.warn({
      event: 'ACCESS_DENIED',
      userId: user.id,
      ticketId,
      action,
    });
    throw new ForbiddenException('No tienes permiso para realizar esta acción');
  }

  private staleTicket(): ConflictException {
    return new ConflictException(
      'El ticket cambió mientras lo editabas; vuelve a intentarlo',
    );
  }
}
