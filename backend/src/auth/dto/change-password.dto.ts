import { IsString, Length } from 'class-validator';
import { IsValidPassword } from '../../common/decorators/is-valid-password.decorator.js';

export class ChangePasswordDto {
  // No complexity rules here (those are for choosing a password), only a size cap.
  @IsString()
  @Length(1, 128)
  currentPassword!: string;

  @IsValidPassword()
  newPassword!: string;
}
