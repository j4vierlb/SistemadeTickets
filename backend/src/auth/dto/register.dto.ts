import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'El correo no es válido' })
  @MaxLength(255)
  email!: string;

  /** Policy: 10 to 128 characters with at least one letter and one digit. The upper bound avoids hashing huge inputs. */
  @IsString()
  @Length(10, 128, {
    message: 'La contraseña debe tener entre 10 y 128 caracteres',
  })
  @Matches(/^(?=.*\p{L})(?=.*\d).+$/u, {
    message: 'La contraseña debe incluir al menos una letra y un número',
  })
  password!: string;

  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'El nombre debe tener entre 2 y 120 caracteres' })
  fullName!: string;
}
