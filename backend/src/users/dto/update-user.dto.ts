import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { trim } from '../../common/transformers.js';
import { Role } from '../role.enum.js';

/** Email and password are deliberately not editable here. */
export class UpdateUserDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'El nombre debe tener entre 2 y 120 caracteres' })
  fullName?: string;

  @IsOptional()
  @IsEnum(Role, { message: 'El rol no es válido' })
  role?: Role;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
