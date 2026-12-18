import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ComplaintChannel,
  ComplaintStatus,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  UserRole,
} from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { IncidentsService } from './incidents.service';

@ApiTags('Incidents & Citizen Complaints')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('severity') severity?: IncidentSeverity,
    @Query('workflowStatus') workflowStatus?: IncidentWorkflowStatus,
    @Query('category') category?: IncidentCategory,
    @Query('search') search?: string,
    @Query('assignedRole') assignedRole?: string,
    @Query('assignedOnly') assignedOnly?: string,
  ) {
    return this.incidentsService.listIncidents(user, {
      severity,
      workflowStatus,
      category,
      search,
      assignedRole,
      assignedOnly: assignedOnly === 'true',
    });
  }

  @Get('meta/catalog')
  getCatalog() {
    return this.incidentsService.getAreasAndUtilities();
  }

  @Get('complaints/list')
  listComplaints(@CurrentUser() user: AuthUser) {
    return this.incidentsService.listComplaints(user);
  }

  @Post('complaints')
  @Roles(UserRole.WATER_AUTHORITY, UserRole.AREA_OFFICER, UserRole.CUSTOMER)
  createComplaint(
    @Body()
    body: {
      channel: ComplaintChannel;
      areaId?: string;
      utilityId?: string;
      reporterName: string;
      reporterPhone: string;
      address: string;
      content: string;
      linkedIncidentId?: string;
      receivedAt?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.createComplaint(body, user);
  }

  @Patch('complaints/:id')
  @Roles(UserRole.WATER_AUTHORITY, UserRole.AREA_OFFICER)
  updateComplaint(
    @Param('id') id: string,
    @Body()
    body: { status: ComplaintStatus; resolutionNote?: string; linkedIncidentId?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.updateComplaint(id, body, user);
  }

  @Get(':id')
  getDetail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.incidentsService.getIncidentDetail(id, user);
  }

  @Post(':id/assign')
  @Roles(UserRole.CUSTOMER, UserRole.WATER_AUTHORITY, UserRole.HEALTH_AUTHORITY)
  assign(
    @Param('id') id: string,
    @Body() body: { assignedToRole?: UserRole; note?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.assignIncident(id, body, user);
  }

  @Post(':id/undo-assign')
  @Roles(UserRole.CUSTOMER, UserRole.WATER_AUTHORITY, UserRole.HEALTH_AUTHORITY)
  undoAssign(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.undoAssignIncident(id, body ?? {}, user);
  }

  @Post(':id/progress')
  @Roles(
    UserRole.UTILITY,
    UserRole.OPERATOR,
    UserRole.WATER_AUTHORITY,
    UserRole.HEALTH_AUTHORITY,
  )
  progress(
    @Param('id') id: string,
    @Body()
    body: {
      workflowStatus?: IncidentWorkflowStatus;
      explanation?: string;
      correctiveAction?: string;
      verificationEvidence?: string;
      note?: string;
    },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.updateProgress(id, body, user);
  }

  @Post(':id/verify-close')
  @Roles(UserRole.WATER_AUTHORITY, UserRole.HEALTH_AUTHORITY)
  verifyClose(
    @Param('id') id: string,
    @Body() body: { approved: boolean; closeBasis: string; verificationEvidence?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.incidentsService.verifyOrClose(id, body, user);
  }
}
