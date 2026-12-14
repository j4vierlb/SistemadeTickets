import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../common/auth-user.js';
import { TicketPriority, TicketStatus } from '../tickets/ticket.enums.js';
import { Role } from '../users/role.enum.js';

export interface Metrics {
  total: number;
  byStatus: Record<TicketStatus, number>;
  byPriority: Record<TicketPriority, number>;
  /** Average hours from creation to resolution, over tickets that have been resolved; null if none. */
  averageResolutionHours: number | null;
}

const zeroed = <K extends string>(values: Record<string, K>) =>
  Object.fromEntries(Object.values(values).map((key) => [key, 0])) as Record<
    K,
    number
  >;

@Injectable()
export class DashboardService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** ADMIN sees every ticket; a TECHNICIAN sees the metrics of their own assigned tickets. */
  async metrics(user: AuthUser): Promise<Metrics> {
    const scoped = user.role !== Role.ADMIN;
    const scope = scoped ? 'AND assigned_to = $1' : '';
    const params = scoped ? [user.id] : [];

    const counts: Array<{
      status: TicketStatus;
      priority: TicketPriority;
      count: number;
    }> = await this.dataSource.query(
      `SELECT status, priority, COUNT(*)::int AS count
           FROM tickets
          WHERE deleted_at IS NULL ${scope}
          GROUP BY status, priority`,
      params,
    );
    const [resolution]: Array<{ hours: string | null }> =
      await this.dataSource.query(
        `SELECT AVG(EXTRACT(EPOCH FROM (resolved_at - created_at))) / 3600 AS hours
           FROM tickets
          WHERE deleted_at IS NULL AND resolved_at IS NOT NULL ${scope}`,
        params,
      );

    const byStatus = zeroed<TicketStatus>(TicketStatus);
    const byPriority = zeroed<TicketPriority>(TicketPriority);
    let total = 0;
    for (const row of counts) {
      byStatus[row.status] += row.count;
      byPriority[row.priority] += row.count;
      total += row.count;
    }

    return {
      total,
      byStatus,
      byPriority,
      averageResolutionHours:
        resolution?.hours == null
          ? null
          : Math.round(Number(resolution.hours) * 10) / 10,
    };
  }
}
