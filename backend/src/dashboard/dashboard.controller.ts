import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth-user.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { Role } from '../users/role.enum.js';
import { DashboardService, type Metrics } from './dashboard.service.js';

@ApiTags('dashboard')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.TECHNICIAN)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('metrics')
  metrics(@CurrentUser() user: AuthUser): Promise<Metrics> {
    return this.dashboard.metrics(user);
  }
}
