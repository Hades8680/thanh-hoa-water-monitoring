import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { QaqcStatus, UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { StationsService } from './stations.service';

@ApiTags('M3 - Stations & Map')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('stations')
export class StationsController {
  constructor(private readonly stationsService: StationsService) {}

  @Get('map')
  getMap(@CurrentUser() user: AuthUser) {
    return this.stationsService.getMapData(user);
  }

  @Get(':id')
  getDetail(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('range') range?: string,
  ) {
    return this.stationsService.getStationDetail(id, user, range);
  }

  @Post('measurements/:measurementId/flag')
  @Roles(UserRole.OPERATOR)
  flagMeasurement(
    @Param('measurementId') measurementId: string,
    @Body() body: { qaqcStatus: QaqcStatus; reason: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.stationsService.flagMeasurement(measurementId, body, user);
  }
}
