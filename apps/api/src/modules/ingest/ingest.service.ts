import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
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
import { RealtimeService } from '../realtime/realtime.service';

export interface IngestIotDto {
  stationCode: string;
  parameterCode: string;
  rawValue: number;
  measuredAt?: string;
  source?: MeasurementSource;
}

@Injectable()
export class IngestService implements OnModuleInit {
  private readonly logger = new Logger(IngestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
  ) {}

  async onModuleInit() {
    if (process.env.AUTO_SIMULATE_IOT !== 'false') {
      await this.syncSimulatedStations();
    }
  }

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
   * Duy trì tín hiệu quan trắc trực tuyến cho các trạm đang hoạt động (trước khi đấu nối cảm biến phần cứng thật).
   * Tắt bằng biến môi trường AUTO_SIMULATE_IOT=false khi kết nối hệ thống IoT thực tế.
   */
  private async syncSimulatedStations() {
    try {
      const now = new Date();
      const stations = await this.prisma.station.findMany({
        include: { devices: true },
      });

      const activeChlorineIncident = await this.prisma.incident.findFirst({
        where: {
          station: { code: 'TRAM-NS-02' },
          parameterCode: 'FREE_CHLORINE',
          workflowStatus: { not: IncidentWorkflowStatus.CLOSED },
        },
        select: { id: true },
      });

      const batch: Array<{
        stationId: string;
        deviceId: string | null;
        parameterCode: string;
        source: MeasurementSource;
        rawValue: number;
        unit: string;
        measuredAt: Date;
        receivedAt: Date;
        qaqcStatus: QaqcStatus;
        isCompliant: boolean;
        appliedThresholdText: string;
      }> = [];

      for (const st of stations) {
        const dev = st.devices[0];
        // Giữ nguyên các trạm mô phỏng sự cố kết nối / bảo trì / chưa đấu nối
        if (
          st.status === StationStatus.MAINTENANCE ||
          st.status === StationStatus.NO_DATA ||
          Boolean(dev?.lastSignalLossReason)
        ) {
          continue;
        }

        const measuredAt = new Date(now.getTime() - 2 * 60 * 1000);
        const receivedAt = new Date(now.getTime() - 90 * 1000);
        const lastAgeMins = st.lastReceivedAt
          ? (now.getTime() - st.lastReceivedAt.getTime()) / 60000
          : 999;

        await this.prisma.station.update({
          where: { id: st.id },
          data: {
            status: StationStatus.ONLINE,
            lastMeasuredAt: measuredAt,
            lastReceivedAt: receivedAt,
          },
        });

        if (dev) {
          await this.prisma.device.update({
            where: { id: dev.id },
            data: {
              status: DeviceStatus.ACTIVE,
              lastHeartbeatAt: receivedAt,
            },
          });
        }

        // Bổ sung 1 chu kỳ bản ghi đo mới mỗi >= 14 phút để biểu đồ 24h luôn tươi mà không phình DB
        if (lastAgeMins >= 14) {
          const jitter = () => (Math.random() - 0.5) * 0.14;
          const phVal = Number((7.15 + jitter()).toFixed(2));
          const turbVal = Number((0.58 + Math.random() * 0.35).toFixed(2));
          const clVal =
            st.code === 'TRAM-NS-02' && activeChlorineIncident
              ? Number((0.12 + Math.random() * 0.04).toFixed(2))
              : Number((0.46 + jitter()).toFixed(2));

          const readings = [
            { code: 'PH', val: phVal, unit: '–', threshold: '6,0–8,5' },
            { code: 'TURBIDITY', val: turbVal, unit: 'NTU', threshold: '≤ 2 NTU' },
            { code: 'FREE_CHLORINE', val: clVal, unit: 'mg/L', threshold: '0,2–1,0 mg/L' },
          ];
          for (const r of readings) {
            batch.push({
              stationId: st.id,
              deviceId: dev?.id ?? null,
              parameterCode: r.code,
              source: MeasurementSource.INDEPENDENT_IOT,
              rawValue: r.val,
              unit: r.unit,
              measuredAt,
              receivedAt,
              qaqcStatus: QaqcStatus.VALID,
              isCompliant: evaluateCompliance({ parameterCode: r.code, value: r.val }),
              appliedThresholdText: r.threshold,
            });
          }
        }
      }

      if (batch.length > 0) {
        await this.prisma.measurement.createMany({ data: batch });
        // Dọn bản ghi cũ hơn 35 ngày để tối ưu dung lượng PostgreSQL
        const pruneBefore = new Date(now.getTime() - 35 * 24 * 3600 * 1000);
        await this.prisma.measurement.deleteMany({
          where: { measuredAt: { lt: pruneBefore } },
        });
        this.realtimeService.emit('INGEST');
      }
    } catch (err) {
      this.logger.warn(`Simulated IoT sync skipped: ${(err as Error).message}`);
    }
  }

  /**
   * Giám sát nền định kỳ 5 phút:
   * - Duy trì heartbeat mô phỏng (hoặc phát hiện mất tín hiệu > 30 phút khi kết nối IoT thật)
   * - Cập nhật leo thang sự cố 1h / 4h / 24h
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async runPeriodicChecks() {
    try {
      const now = Date.now();
      const cutoff30m = new Date(now - 30 * 60000);

      if (process.env.AUTO_SIMULATE_IOT !== 'false') {
        await this.syncSimulatedStations();
      } else {
        // 1. Signal loss > 30 min (real hardware IoT mode)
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
          this.realtimeService.emit({
            type: 'INCIDENTS',
            title: `Leo thang cảnh báo ${inc.code}`,
            message: `Sự cố ${inc.code} đã tự động chuyển mức nhắc việc/leo thang theo SLA.`,
            tone: 'DANGER',
            href: `/incidents?id=${inc.id}`,
            utilityId: inc.utilityId,
            areaId: inc.areaId,
          });
        }
      }
    } catch (err) {
      this.logger.warn(`Periodic monitoring skipped: ${(err as Error).message}`);
    }
  }
}
