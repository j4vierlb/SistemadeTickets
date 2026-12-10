import { IsEnum } from 'class-validator';
import { TicketStatus } from '../ticket.enums.js';

export class ChangeStatusDto {
  @IsEnum(TicketStatus, { message: 'El estado no es válido' })
  status!: TicketStatus;
}
