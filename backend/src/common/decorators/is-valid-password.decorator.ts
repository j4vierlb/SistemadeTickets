import { applyDecorators } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';

/** Password policy: 10 to 128 characters with at least one letter and one digit. The upper bound avoids hashing huge inputs. */
export function IsValidPassword() {
  return applyDecorators(
    IsString(),
    Length(10, 128, {
      message: 'La contraseña debe tener entre 10 y 128 caracteres',
    }),
    Matches(/^(?=.*\p{L})(?=.*\d).+$/u, {
      message: 'La contraseña debe incluir al menos una letra y un número',
    }),
  );
}
