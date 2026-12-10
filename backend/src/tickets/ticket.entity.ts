import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { checkIn } from '../database/check-in.js';
import { User } from '../users/user.entity.js';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from './ticket.enums.js';

@Entity('tickets')
@Check('chk_tickets_category', checkIn('category', TicketCategory))
@Check('chk_tickets_priority', checkIn('priority', TicketPriority))
@Check('chk_tickets_status', checkIn('status', TicketStatus))
@Check('chk_tickets_title_not_blank', 'length(btrim("title")) > 0')
export class Ticket {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 150 })
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Index('idx_tickets_category')
  @Column({ type: 'varchar', length: 20 })
  category!: TicketCategory;

  @Index('idx_tickets_priority')
  @Column({ type: 'varchar', length: 20, default: TicketPriority.MEDIUM })
  priority!: TicketPriority;

  @Index('idx_tickets_status')
  @Column({ type: 'varchar', length: 20, default: TicketStatus.OPEN })
  status!: TicketStatus;

  @Index('idx_tickets_created_by')
  @Column({ name: 'created_by', type: 'uuid' })
  createdById!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'created_by' })
  createdBy!: Relation<User>;

  @Index('idx_tickets_assigned_to')
  @Column({ name: 'assigned_to', type: 'uuid', nullable: true })
  assignedToId!: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'assigned_to' })
  assignedTo!: Relation<User> | null;

  @Index('idx_tickets_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  /** Soft delete: TypeORM filters rows with a value here out of normal queries. */
  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt!: Date | null;
}
