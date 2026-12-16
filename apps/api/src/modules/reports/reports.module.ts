import { Module } from '@nestjs/common';
import { UtilitiesModule } from '../utilities/utilities.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [UtilitiesModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
