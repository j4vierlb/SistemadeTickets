import { RefreshToken } from '../auth/refresh-token.entity.js';
import { Comment } from '../comments/comment.entity.js';
import { TicketStatusHistory } from '../tickets/ticket-status-history.entity.js';
import { Ticket } from '../tickets/ticket.entity.js';
import { User } from '../users/user.entity.js';

export const entities = [
  User,
  RefreshToken,
  Ticket,
  TicketStatusHistory,
  Comment,
];
