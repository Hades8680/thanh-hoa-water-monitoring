import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { AuditService } from './audit.service';

@ApiTags('Audit & Thresholds')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('logs')
  @Roles(
    UserRole.CUSTOMER,
    UserRole.WATER_AUTHORITY,
    UserRole.HEALTH_AUTHORITY,
    UserRole.OPERATOR,
    UserRole.UTILITY,
  )
  getLogs(@Query('action') action?: string, @Query('limit') limit?: string) {
    return this.auditService.findLogs({
      action,
      limit: limit ? Number(limit) : 100,
    });
  }

  @Get('parameters')
  getParameters() {
    return this.auditService.getParameterConfigs();
  }

  @Patch('parameters/:code')
  @Roles(UserRole.WATER_AUTHORITY, UserRole.HEALTH_AUTHORITY)
  updateParameter(
    @Param('code') code: string,
    @Body()
    body: {
      minValue?: number | null;
      maxValue?: number | null;
      thresholdDisplay?: string;
      wqciWeight?: number;
      deviceErrorMargin?: number | null;
      reason: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.auditService.updateParameterConfig(code, body, user);
  }
}
