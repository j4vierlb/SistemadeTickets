import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { toBoolean, trim } from '../../common/transformers.js';
import {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../ticket.enums.js';

/** Sort keys are a whitelist: the value never reaches SQL as text. */
export const TICKET_SORTS = [
  'createdAt',
  '-createdAt',
  'updatedAt',
  '-updatedAt',
  'priority',
  '-priority',
] as const;
export type TicketSort = (typeof TICKET_SORTS)[number];

export class ListTicketsQueryDto extends PaginationQueryDto {
  /** Free-text search over title and description. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  @IsOptional()
  @IsEnum(TicketCategory)
  category?: TicketCategory;

  @IsOptional()
  @IsUUID()
  assignedTo?: string;

  /** `unassigned=true` lists tickets with no technician yet. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  unassigned?: boolean;

  @IsOptional()
  @IsIn(TICKET_SORTS)
  sort: TicketSort = '-createdAt';
}
