import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, Length } from 'class-validator';
import { trim } from '../../common/transformers.js';
import { TicketCategory, TicketPriority } from '../ticket.enums.js';

export class UpdateTicketDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(3, 150, { message: 'El título debe tener entre 3 y 150 caracteres' })
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 5000, {
    message: 'La descripción debe tener entre 1 y 5000 caracteres',
  })
  description?: string;

  @IsOptional()
  @IsEnum(TicketCategory, { message: 'La categoría no es válida' })
  category?: TicketCategory;

  @IsOptional()
  @IsEnum(TicketPriority, { message: 'La prioridad no es válida' })
  priority?: TicketPriority;
}
