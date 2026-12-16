import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { UtilitiesService } from './utilities.service';

@ApiTags('M2 - Utilities Ranking')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
  UserRole.CUSTOMER,
  UserRole.WATER_AUTHORITY,
  UserRole.HEALTH_AUTHORITY,
  UserRole.OPERATOR,
  UserRole.UTILITY,
)
@Controller('utilities')
export class UtilitiesController {
  constructor(private readonly utilitiesService: UtilitiesService) {}

  @Get('ranking')
  getRanking(@CurrentUser() user: AuthUser, @Query('period') period?: string) {
    return this.utilitiesService.computeUtilitiesMetrics(user, period);
  }

  @Get(':id')
  getDetail(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('period') period?: string,
  ) {
    return this.utilitiesService.getUtilityDetail(id, user, period);
  }
}
