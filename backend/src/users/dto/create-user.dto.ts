import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsString, Length, MaxLength } from 'class-validator';
import { IsValidPassword } from '../../common/decorators/is-valid-password.decorator.js';
import { normalizeEmail, trim } from '../../common/transformers.js';
import { Role } from '../role.enum.js';

export class CreateUserDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(255)
  email!: string;

  @IsValidPassword()
  password!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'El nombre debe tener entre 2 y 120 caracteres' })
  fullName!: string;

  @IsEnum(Role, { message: 'El rol no es válido' })
  role!: Role;
}
