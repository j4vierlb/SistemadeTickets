import { IsUUID, ValidateIf } from 'class-validator';

export class AssignTicketDto {
  /** A technician's id, or null to remove the assignment. The field itself is required. */
  @ValidateIf((_, value) => value !== null)
  @IsUUID('all', { message: 'El identificador del técnico no es válido' })
  assignedToId!: string | null;
}
