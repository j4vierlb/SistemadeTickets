import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../common/auth-user.js';
import { TicketStatus } from '../tickets/ticket.enums.js';
import { TicketsService } from '../tickets/tickets.service.js';
import type { Role } from '../users/role.enum.js';
import { Comment } from './comment.entity.js';
import type { CreateCommentDto } from './dto/create-comment.dto.js';

export interface CommentView {
  id: string;
  body: string;
  author: { id: string; fullName: string; role: Role };
  createdAt: Date;
}

const MAX_COMMENTS = 500;

function toView(comment: Comment): CommentView {
  return {
    id: comment.id,
    body: comment.body,
    author: {
      id: comment.author.id,
      fullName: comment.author.fullName,
      role: comment.author.role,
    },
    createdAt: comment.createdAt,
  };
}

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment) private readonly comments: Repository<Comment>,
    private readonly tickets: TicketsService,
  ) {}

  async list(ticketId: string, user: AuthUser): Promise<CommentView[]> {
    await this.tickets.findAccessible(ticketId, user); // 404 if the user cannot see the ticket
    const rows = await this.comments
      .createQueryBuilder('c')
      .leftJoin('c.author', 'author')
      .addSelect(['author.id', 'author.fullName', 'author.role'])
      .where('c.ticketId = :ticketId', { ticketId })
      .orderBy('c.createdAt', 'ASC')
      .addOrderBy('c.id', 'ASC')
      .limit(MAX_COMMENTS)
      .getMany();
    return rows.map(toView);
  }

  async create(
    ticketId: string,
    dto: CreateCommentDto,
    user: AuthUser,
  ): Promise<CommentView> {
    const ticket = await this.tickets.findAccessible(ticketId, user);
    if (ticket.status === TicketStatus.CLOSED) {
      throw new ConflictException('Un ticket cerrado no admite comentarios');
    }
    const saved = await this.comments.save(
      this.comments.create({
        ticketId,
        authorId: user.id, // always the caller
        body: dto.body,
      }),
    );
    return {
      id: saved.id,
      body: saved.body,
      author: { id: user.id, fullName: user.fullName, role: user.role },
      createdAt: saved.createdAt,
    };
  }
}
