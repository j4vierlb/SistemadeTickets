import { IsValidPassword } from '../../common/decorators/is-valid-password.decorator.js';

export class ResetPasswordDto {
  @IsValidPassword()
  password!: string;
}
