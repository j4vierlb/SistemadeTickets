import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { trim } from '../../common/transformers.js';

export class CreateCommentDto {
  @Transform(trim)
  @IsString()
  @Length(1, 2000, {
    message: 'El comentario debe tener entre 1 y 2000 caracteres',
  })
  body!: string;
}
