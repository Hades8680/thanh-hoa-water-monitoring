import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MaintenanceStatus, MaintenanceType, UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { DevicesService } from './devices.service';

@ApiTags('M4 - Devices & Operations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
// PRD Section 2: UTILITY does NOT view M4; AREA_OFFICER only views M1, M3, M5.
@Roles(
  UserRole.CUSTOMER,
  UserRole.WATER_AUTHORITY,
  UserRole.HEALTH_AUTHORITY,
  UserRole.OPERATOR,
)
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Get()
  getOverviewAndList() {
    return this.devicesService.getOverviewAndList();
  }

  @Get('tickets')
  listTickets() {
    return this.devicesService.listTickets();
  }

  @Post('tickets')
  @Roles(UserRole.OPERATOR, UserRole.WATER_AUTHORITY)
  createTicket(
    @Body()
    body: {
      deviceId: string;
      type: MaintenanceType;
      title: string;
      description: string;
      downtimeReason?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.devicesService.createTicket(body, user);
  }

  @Patch('tickets/:id')
  @Roles(UserRole.OPERATOR, UserRole.WATER_AUTHORITY)
  updateTicket(
    @Param('id') id: string,
    @Body()
    body: { status?: MaintenanceStatus; downtimeReason?: string; description?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.devicesService.updateTicket(id, body, user);
  }

  @Post(':id/calibrate')
  @Roles(UserRole.OPERATOR)
  renewCalibration(
    @Param('id') id: string,
    @Body() body: { calibrationDate: string; calibrationExpiresAt: string; note?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.devicesService.renewCalibration(id, body, user);
  }
}
