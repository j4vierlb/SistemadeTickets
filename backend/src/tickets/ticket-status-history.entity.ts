import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { checkIn } from '../database/check-in.js';
import { User } from '../users/user.entity.js';
import { Ticket } from './ticket.entity.js';
import { TicketStatus } from './ticket.enums.js';

/** Append-only audit trail of status changes. */
@Entity('ticket_status_history')
@Index('idx_ticket_status_history_ticket', ['ticketId', 'changedAt'])
@Check('chk_history_from_status', checkIn('from_status', TicketStatus, true))
@Check('chk_history_to_status', checkIn('to_status', TicketStatus))
export class TicketStatusHistory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'ticket_id', type: 'uuid' })
  ticketId!: string;

  @ManyToOne(() => Ticket, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'ticket_id' })
  ticket!: Relation<Ticket>;

  /** Null when the row records the ticket's creation. */
  @Column({ name: 'from_status', type: 'varchar', length: 20, nullable: true })
  fromStatus!: TicketStatus | null;

  @Column({ name: 'to_status', type: 'varchar', length: 20 })
  toStatus!: TicketStatus;

  @Column({ name: 'changed_by', type: 'uuid' })
  changedById!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'changed_by' })
  changedBy!: Relation<User>;

  @CreateDateColumn({ name: 'changed_at', type: 'timestamptz' })
  changedAt!: Date;
}
