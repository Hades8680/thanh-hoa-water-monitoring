import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthUser } from '../../common/types/auth-user';
import { CreateLabSampleDto, ReportsService } from './reports.service';

@ApiTags('Reports, Lab & K8 Reconciliation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
  UserRole.CUSTOMER,
  UserRole.WATER_AUTHORITY,
  UserRole.HEALTH_AUTHORITY,
  UserRole.OPERATOR,
  UserRole.UTILITY,
)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('lab-samples')
  listLabSamples(@CurrentUser() user: AuthUser) {
    return this.reportsService.listLabSamples(user);
  }

  @Post('lab-samples')
  @Roles(UserRole.HEALTH_AUTHORITY, UserRole.WATER_AUTHORITY, UserRole.UTILITY)
  createLabSample(@Body() dto: CreateLabSampleDto, @CurrentUser() user: AuthUser) {
    return this.reportsService.createLabSample(dto, user);
  }

  @Get('lab-template')
  async downloadTemplate(@Res() res: Response) {
    const buffer = await this.reportsService.generateLabExcelTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="mau-nhap-xet-nghiem-nhom-A.xlsx"');
    res.send(buffer);
  }

  @Post('lab-samples/import-excel')
  @Roles(UserRole.HEALTH_AUTHORITY, UserRole.WATER_AUTHORITY, UserRole.UTILITY)
  @UseInterceptors(FileInterceptor('file'))
  importExcel(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthUser) {
    if (!file) {
      throw new BadRequestException('Vui lòng đính kèm file Excel (.xlsx).');
    }
    return this.reportsService.importLabExcel(file.buffer, user);
  }

  @Get('k8-comparison')
  getK8Comparison(@CurrentUser() user: AuthUser) {
    return this.reportsService.getK8Comparison(user);
  }

  @Get('follow-ups')
  listFollowUps(@CurrentUser() user: AuthUser) {
    return this.reportsService.listFollowUps(user);
  }

  @Patch('follow-ups/:id/complete')
  @Roles(UserRole.WATER_AUTHORITY, UserRole.HEALTH_AUTHORITY, UserRole.UTILITY)
  completeFollowUp(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.reportsService.completeFollowUp(id, user);
  }

  @Get('summary')
  getSummary(
    @CurrentUser() user: AuthUser,
    @Query('periodType') periodType?: 'week' | 'month' | 'quarter',
  ) {
    return this.reportsService.getReportSummary(user, periodType || 'month');
  }

  @Get('export/excel')
  async exportExcel(
    @CurrentUser() user: AuthUser,
    @Query('periodType') periodType: 'week' | 'month' | 'quarter' = 'month',
    @Res() res: Response,
  ) {
    const buffer = await this.reportsService.exportExcelReport(user, periodType);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bao-cao-nuoc-sach-thanh-hoa-${periodType}.xlsx"`,
    );
    res.send(buffer);
  }

  @Get('export/pdf')
  async exportPdf(
    @CurrentUser() user: AuthUser,
    @Query('periodType') periodType: 'week' | 'month' | 'quarter' = 'month',
    @Res() res: Response,
  ) {
    const buffer = await this.reportsService.exportPdfReport(user, periodType);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bao-cao-nuoc-sach-thanh-hoa-${periodType}.pdf"`,
    );
    res.send(buffer);
  }
}
