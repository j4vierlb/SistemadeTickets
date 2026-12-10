import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth-user.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { Page } from '../common/dto/pagination-query.dto.js';
import { Role } from '../users/role.enum.js';
import { AssignTicketDto } from './dto/assign-ticket.dto.js';
import { ChangeStatusDto } from './dto/change-status.dto.js';
import { CreateTicketDto } from './dto/create-ticket.dto.js';
import { ListTicketsQueryDto } from './dto/list-tickets-query.dto.js';
import { UpdateTicketDto } from './dto/update-ticket.dto.js';
import {
  TicketsService,
  type HistoryEntryView,
  type TicketView,
} from './tickets.service.js';

/**
 * Any authenticated user may reach these routes; what they can see and do is
 * decided per ticket in TicketsService (ownership), plus @Roles where a route
 * is reserved for a role.
 */
@ApiTags('tickets')
@ApiBearerAuth()
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  create(
    @Body() dto: CreateTicketDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TicketView> {
    return this.tickets.create(dto, user);
  }

  @Get()
  list(
    @Query() query: ListTicketsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Page<TicketView>> {
    return this.tickets.list(query, user);
  }

  @Get(':id')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<TicketView> {
    return this.tickets.getOne(id, user);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TicketView> {
    return this.tickets.update(id, dto, user);
  }

  @Patch(':id/status')
  changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeStatusDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TicketView> {
    return this.tickets.changeStatus(id, dto.status, user);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/assignee')
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignTicketDto,
    @CurrentUser() user: AuthUser,
  ): Promise<TicketView> {
    return this.tickets.assign(id, dto, user);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.tickets.remove(id, user);
  }

  @Get(':id/history')
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<HistoryEntryView[]> {
    return this.tickets.getHistory(id, user);
  }
}
