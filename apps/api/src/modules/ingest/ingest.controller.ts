import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { IngestIotDto, IngestService } from './ingest.service';

@ApiTags('IoT & SCADA Ingestion')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ingest')
export class IngestController {
  constructor(private readonly ingestService: IngestService) {}

  @Post('iot')
  @Roles(UserRole.OPERATOR, UserRole.WATER_AUTHORITY, UserRole.UTILITY)
  ingestIot(@Body() dto: IngestIotDto) {
    return this.ingestService.ingestReading(dto);
  }
}
