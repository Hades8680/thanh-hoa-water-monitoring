import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  DeviceStatus,
  EscalationLevel,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  MaintenanceStatus,
  MeasurementSource,
  NotificationChannel,
  NotificationLevel,
  QaqcStatus,
  StationStatus,
  UserRole,
} from '@prisma/client';
import { evaluateCompliance } from '@water/shared';
import { PrismaService } from '../../prisma/prisma.service';

export interface IngestIotDto {
  stationCode: string;
  parameterCode: string;
  rawValue: number;
  measuredAt?: string;
  source?: MeasurementSource;
}

@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Tiếp nhận bản ghi đo IoT/SCADA theo PRD mục 5 & 6:
   * - Tách measuredAt và receivedAt.
   * - Tự động gắn cờ QA/QC (MAINTENANCE / OUT_OF_RANGE / FLATLINE >2h).
   * - Không sửa rawValue.
   * - Bản ghi QA/QC không hợp lệ KHÔNG tạo sự kiện cảnh báo.
   * - Vượt ngưỡng liên tục >= 15 phút tạo sự cố Đỏ tự động.
   */
  async ingestReading(dto: IngestIotDto) {
    const station = await this.prisma.station.findUnique({
      where: { code: dto.stationCode },
      include: {
        plant: true,
        devices: true,
        maintenanceTickets: {
          where: { status: { not: MaintenanceStatus.RESOLVED } },
        },
      },
    });
    if (!station) {
      throw new BadRequestException(`Không tìm thấy trạm mã ${dto.stationCode}`);
    }

    const cfg = await this.prisma.parameterConfig.findUnique({
      where: { code: dto.parameterCode },
    });
    if (!cfg) {
      throw new BadRequestException(`Không tìm thấy thông số ${dto.parameterCode}`);
    }

    const measuredAt = dto.measuredAt ? new Date(dto.measuredAt) : new Date();
    const receivedAt = new Date();
    const source = dto.source ?? MeasurementSource.INDEPENDENT_IOT;

    // Automatic QA/QC evaluation
    let qaqcStatus: QaqcStatus = QaqcStatus.VALID;
    if (station.status === StationStatus.MAINTENANCE) {
      qaqcStatus = QaqcStatus.MAINTENANCE;
    } else if (
      (cfg.sensorMinRange !== null && dto.rawValue < cfg.sensorMinRange) ||
      (cfg.sensorMaxRange !== null && dto.rawValue > cfg.sensorMaxRange)
    ) {
      qaqcStatus = QaqcStatus.OUT_OF_RANGE;
    } else {
      // Check flatline > 2 hours (all readings in last 2h identical)
      const last2h = await this.prisma.measurement.findMany({
        where: {
          stationId: station.id,
          parameterCode: dto.parameterCode,
          source,
          measuredAt: { gte: new Date(measuredAt.getTime() - 2 * 3600 * 1000) },
        },
        orderBy: { measuredAt: 'desc' },
        take: 12,
      });
      if (last2h.length >= 4 && last2h.every((r) => r.rawValue === dto.rawValue)) {
        qaqcStatus = QaqcStatus.FLATLINE;
      }
    }

    const isCompliant = evaluateCompliance({
      parameterCode: dto.parameterCode,
      value: dto.rawValue,
      minValue: cfg.minValue,
      maxValue: cfg.maxValue,
      exclusiveMax: cfg.exclusiveMax,
    });

    const measurement = await this.prisma.measurement.create({
      data: {
        stationId: station.id,
        deviceId: station.devices[0]?.id ?? null,
        parameterCode: dto.parameterCode,
        source,
        rawValue: dto.rawValue,
        unit: cfg.unit,
        measuredAt,
        receivedAt,
        qaqcStatus,
        isCompliant,
        appliedThresholdText: cfg.thresholdDisplay,
      },
    });

    if (source === MeasurementSource.INDEPENDENT_IOT) {
      await this.prisma.station.update({
        where: { id: station.id },
        data: {
          lastMeasuredAt: measuredAt,
          lastReceivedAt: receivedAt,
          status:
            station.status === StationStatus.SIGNAL_LOSS ||
            station.status === StationStatus.NO_DATA
              ? StationStatus.ONLINE
              : station.status,
        },
      });
      if (station.devices[0]) {
        await this.prisma.device.update({
          where: { id: station.devices[0].id },
          data: {
            lastHeartbeatAt: receivedAt,
            status:
              station.devices[0].status === DeviceStatus.SIGNAL_LOSS
                ? DeviceStatus.ACTIVE
                : station.devices[0].status,
          },
        });
      }
    }

    // Evaluate continuous >= 15 min breach ONLY for valid independent IoT records
    let incidentCreated: any = null;
    if (
      source === MeasurementSource.INDEPENDENT_IOT &&
      qaqcStatus === QaqcStatus.VALID &&
      !isCompliant
    ) {
      const recentValid = await this.prisma.measurement.findMany({
        where: {
          stationId: station.id,
          parameterCode: dto.parameterCode,
          source: MeasurementSource.INDEPENDENT_IOT,
          qaqcStatus: QaqcStatus.VALID,
          measuredAt: { gte: new Date(measuredAt.getTime() - 25 * 60000) },
        },
        orderBy: { measuredAt: 'desc' },
      });

      let oldestBreach = measuredAt;
      for (const r of recentValid) {
        if (!r.isCompliant) {
          oldestBreach = r.measuredAt;
        } else {
          break;
        }
      }
      const breachDurationMins = (measuredAt.getTime() - oldestBreach.getTime()) / 60000;

      if (breachDurationMins >= 15) {
        const existingOpen = await this.prisma.incident.findFirst({
          where: {
            stationId: station.id,
            parameterCode: dto.parameterCode,
            workflowStatus: { not: IncidentWorkflowStatus.CLOSED },
          },
        });
        if (!existingOpen) {
          const count = await this.prisma.incident.count();
          const code = `SC-2026-${String(count + 1).padStart(3, '0')}`;
          incidentCreated = await this.prisma.incident.create({
            data: {
              code,
              stationId: station.id,
              plantId: station.plantId,
              utilityId: station.plant.utilityId,
              areaId: station.areaId,
              category: IncidentCategory.PHYSICO_CHEMICAL,
              severity: IncidentSeverity.RED,
              workflowStatus: IncidentWorkflowStatus.NEW,
              escalationLevel: EscalationLevel.NONE,
              parameterCode: dto.parameterCode,
              triggerSource: 'IOT_15M',
              triggerRecordId: measurement.id,
              triggerSummary: `${cfg.name} đo được ${dto.rawValue} ${cfg.unit} vượt ngưỡng (${cfg.thresholdDisplay}) liên tục ≥15 phút tại ${station.name}.`,
              appliedThresholdText: cfg.thresholdDisplay,
              slaDeadlineAt: new Date(Date.now() + 24 * 3600 * 1000),
              assignedToRole: UserRole.UTILITY,
              events: {
                create: {
                  action: 'Tạo sự kiện tự động (vượt ngưỡng liên tục ≥15 phút)',
                  toStatus: IncidentWorkflowStatus.NEW,
                },
              },
              notifications: {
                create: [
                  {
                    level: NotificationLevel.RED,
                    channel: NotificationChannel.ZALO_OA,
                    recipientRole: UserRole.CUSTOMER,
                    recipientName: 'Khách hàng',
                    message: `[ĐỎ] ${code}: ${cfg.name} vượt ngưỡng liên tục ≥15 phút tại ${station.name}.`,
                  },
                  {
                    level: NotificationLevel.RED,
                    channel: NotificationChannel.SMS,
                    recipientRole: UserRole.WATER_AUTHORITY,
                    recipientName: 'Cơ quan quản lý cấp nước',
                    message: `[ĐỎ] ${code}: ${cfg.name} = ${dto.rawValue} ${cfg.unit} tại ${station.name}.`,
                  },
                ],
              },
            },
          });
        }
      }
    }

    return { measurement, incidentCreated };
  }

  /**
   * Giám sát nền định kỳ 5 phút:
   * - Phát hiện trạm mất tín hiệu > 30 phút
   * - Cập nhật leo thang sự cố 1h / 4h / 24h
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async runPeriodicChecks() {
    try {
      const now = Date.now();
      const cutoff30m = new Date(now - 30 * 60000);

      // 1. Signal loss > 30 min
      const staleStations = await this.prisma.station.findMany({
        where: {
          status: StationStatus.ONLINE,
          lastReceivedAt: { lt: cutoff30m },
        },
        include: { plant: true, devices: true },
      });

      for (const st of staleStations) {
        await this.prisma.station.update({
          where: { id: st.id },
          data: { status: StationStatus.SIGNAL_LOSS },
        });
        if (st.devices[0]) {
          await this.prisma.device.update({
            where: { id: st.devices[0].id },
            data: { status: DeviceStatus.SIGNAL_LOSS },
          });
        }
      }

      // 2. Escalate unacknowledged / unresolved incidents (1h / 4h / 24h per PRD 5.3)
      const openIncidents = await this.prisma.incident.findMany({
        where: { workflowStatus: { not: IncidentWorkflowStatus.CLOSED } },
      });

      for (const inc of openIncidents) {
        const ageHours = (now - inc.createdAt.getTime()) / 3600000;
        let nextEsc = inc.escalationLevel;

        if (ageHours >= 24) {
          nextEsc = EscalationLevel.ESCALATE_24H;
        } else if (inc.workflowStatus === IncidentWorkflowStatus.NEW && ageHours >= 4) {
          nextEsc = EscalationLevel.ESCALATE_4H;
        } else if (inc.workflowStatus === IncidentWorkflowStatus.NEW && ageHours >= 1) {
          nextEsc = EscalationLevel.REMIND_1H;
        }

        if (nextEsc !== inc.escalationLevel) {
          await this.prisma.incident.update({
            where: { id: inc.id },
            data: { escalationLevel: nextEsc },
          });
        }
      }
    } catch (err) {
      this.logger.warn(`Periodic monitoring skipped: ${(err as Error).message}`);
    }
  }
}
