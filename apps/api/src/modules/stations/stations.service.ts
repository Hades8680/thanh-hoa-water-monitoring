import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  IncidentWorkflowStatus,
  MeasurementSource,
  QaqcStatus,
  StationStatus,
  UserRole,
} from '@prisma/client';
import { calculateWqci } from '@water/shared';
import { buildStationScope, parsePeriodDays } from '../../common/scope.helper';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class StationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getMapData(user: AuthUser) {
    const stationWhere = buildStationScope(user);
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);

    const stations = await this.prisma.station.findMany({
      where: stationWhere,
      include: {
        plant: {
          include: {
            utility: { select: { id: true, code: true, name: true } },
            area: { select: { id: true, code: true, name: true } },
          },
        },
        serviceZone: true,
        area: true,
        devices: true,
        incidents: {
          where: { workflowStatus: { not: IncidentWorkflowStatus.CLOSED } },
          select: { id: true, code: true, severity: true, category: true, workflowStatus: true },
        },
      },
      orderBy: { code: 'asc' },
    });

    const stationIds = stations.map((s) => s.id);
    const recentMeasurements = await this.prisma.measurement.findMany({
      where: {
        stationId: { in: stationIds },
        source: MeasurementSource.INDEPENDENT_IOT,
        measuredAt: { gte: since24h },
      },
      orderBy: { measuredAt: 'desc' },
    });

    const measByStation = new Map<string, typeof recentMeasurements>();
    for (const m of recentMeasurements) {
      const list = measByStation.get(m.stationId) ?? [];
      list.push(m);
      measByStation.set(m.stationId, list);
    }

    const plantMap = new Map<string, any>();
    const zoneMap = new Map<string, any>();

    const stationNodes = stations.map((st) => {
      const stMeas = measByStation.get(st.id) ?? [];
      const wqci24h = calculateWqci(
        stMeas.map((m) => ({
          parameterCode: m.parameterCode,
          qaqcStatus: m.qaqcStatus,
          isCompliant: m.isCompliant,
        })),
      );

      const latestByParam: Record<
        string,
        { rawValue: number; unit: string; measuredAt: Date; qaqcStatus: QaqcStatus; isCompliant: boolean }
      > = {};
      for (const m of stMeas) {
        if (!latestByParam[m.parameterCode]) {
          latestByParam[m.parameterCode] = {
            rawValue: m.rawValue,
            unit: m.unit,
            measuredAt: m.measuredAt,
            qaqcStatus: m.qaqcStatus,
            isCompliant: m.isCompliant,
          };
        }
      }

      let qualityStatus: 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA' = wqci24h.status;
      if (st.status === StationStatus.NO_DATA || stMeas.length === 0) {
        qualityStatus = 'NO_DATA';
      } else if (st.incidents.some((i) => i.severity === 'RED')) {
        qualityStatus = 'RED';
      } else if (st.status === StationStatus.SIGNAL_LOSS && qualityStatus === 'GREEN') {
        qualityStatus = 'YELLOW';
      }

      if (!plantMap.has(st.plant.id)) {
        plantMap.set(st.plant.id, {
          id: st.plant.id,
          code: st.plant.code,
          name: st.plant.name,
          capacityM3Day: st.plant.capacityM3Day,
          lat: st.plant.lat,
          lng: st.plant.lng,
          utilityId: st.plant.utility.id,
          utilityName: st.plant.utility.name,
          areaName: st.plant.area.name,
        });
      }

      if (st.serviceZone) {
        const existing = zoneMap.get(st.serviceZone.id);
        const rankOrder = { RED: 3, YELLOW: 2, GREEN: 1, NO_DATA: 0 };
        const nextStatus = existing
          ? rankOrder[qualityStatus] > rankOrder[existing.status as keyof typeof rankOrder]
            ? qualityStatus
            : existing.status
          : qualityStatus;

        zoneMap.set(st.serviceZone.id, {
          id: st.serviceZone.id,
          code: st.serviceZone.code,
          name: st.serviceZone.name,
          estimatedPopulation: st.serviceZone.estimatedPopulation,
          isPopulationEstimated: st.serviceZone.isPopulationEstimated,
          polygonJson: st.serviceZone.polygonJson,
          plantName: st.plant.name,
          utilityName: st.plant.utility.name,
          status: nextStatus,
        });
      }

      return {
        id: st.id,
        code: st.code,
        name: st.name,
        type: st.type,
        lat: st.lat,
        lng: st.lng,
        status: st.status,
        qualityStatus,
        wqci24h: wqci24h.score,
        lastMeasuredAt: st.lastMeasuredAt,
        lastReceivedAt: st.lastReceivedAt,
        plantId: st.plant.id,
        plantName: st.plant.name,
        utilityId: st.plant.utility.id,
        utilityName: st.plant.utility.name,
        areaId: st.area.id,
        areaName: st.area.name,
        serviceZoneName: st.serviceZone?.name ?? null,
        openIncidentsCount: st.incidents.length,
        latestReadings: latestByParam,
      };
    });

    return {
      updatedAt: new Date().toISOString(),
      plants: Array.from(plantMap.values()),
      serviceZones: Array.from(zoneMap.values()),
      stations: stationNodes,
    };
  }

  async getStationDetail(id: string, user: AuthUser, range?: string) {
    const station = await this.prisma.station.findUnique({
      where: { id },
      include: {
        plant: {
          include: { utility: true },
        },
        serviceZone: true,
        area: true,
        devices: true,
      },
    });
    if (!station) {
      throw new NotFoundException('Không tìm thấy trạm quan trắc');
    }
    if (user.role === UserRole.UTILITY && user.utilityId && station.plant.utilityId !== user.utilityId) {
      throw new ForbiddenException('Bạn không có quyền xem trạm thuộc đơn vị cấp nước khác.');
    }
    if (user.role === UserRole.AREA_OFFICER && user.areaId && station.areaId !== user.areaId) {
      throw new ForbiddenException('Bạn không có quyền xem trạm ngoài địa bàn phụ trách.');
    }

    const days = parsePeriodDays(range || '7d');
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);

    const [measurements, recentAlerts, recentLabSamples, parameterConfigs] = await Promise.all([
      this.prisma.measurement.findMany({
        where: {
          stationId: id,
          source: MeasurementSource.INDEPENDENT_IOT,
          measuredAt: { gte: since },
        },
        include: {
          flagLogs: {
            orderBy: { createdAt: 'desc' },
            include: { flaggedBy: { select: { fullName: true, role: true } } },
          },
        },
        orderBy: { measuredAt: 'asc' },
      }),
      this.prisma.incident.findMany({
        where: { stationId: id },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.labSample.findMany({
        where: {
          OR: [{ stationId: id }, { plantId: station.plantId }],
        },
        include: { results: true },
        orderBy: { sampledAt: 'desc' },
        take: 10,
      }),
      this.prisma.parameterConfig.findMany({
        where: { sourceType: 'IOT_AND_LAB' },
      }),
    ]);

    const wqci = calculateWqci(
      measurements.map((m) => ({
        parameterCode: m.parameterCode,
        qaqcStatus: m.qaqcStatus,
        isCompliant: m.isCompliant,
      })),
    );

    const seriesByParam: Record<
      string,
      Array<{
        id: string;
        measuredAt: string;
        receivedAt: string;
        rawValue: number;
        qaqcStatus: QaqcStatus;
        isCompliant: boolean;
      }>
    > = {
      PH: [],
      TURBIDITY: [],
      FREE_CHLORINE: [],
    };

    for (const m of measurements) {
      if (seriesByParam[m.parameterCode]) {
        seriesByParam[m.parameterCode].push({
          id: m.id,
          measuredAt: m.measuredAt.toISOString(),
          receivedAt: m.receivedAt.toISOString(),
          rawValue: m.rawValue,
          qaqcStatus: m.qaqcStatus,
          isCompliant: m.isCompliant,
        });
      }
    }

    const recentRawRecords = [...measurements].reverse().slice(0, 60);

    return {
      station,
      range: range || '7d',
      wqci,
      thresholds: parameterConfigs,
      series: seriesByParam,
      recentRawRecords,
      recentAlerts,
      recentLabSamples,
    };
  }

  async flagMeasurement(
    measurementId: string,
    payload: { qaqcStatus: QaqcStatus; reason: string },
    user: AuthUser,
  ) {
    const existing = await this.prisma.measurement.findUnique({
      where: { id: measurementId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy bản ghi đo gốc');
    }

    // PRD Principle 1.2: NEVER modify rawValue; only update qaqcStatus & persist history + AuditLog!
    const updated = await this.prisma.measurement.update({
      where: { id: measurementId },
      data: {
        qaqcStatus: payload.qaqcStatus,
      },
    });

    const flagLog = await this.prisma.measurementFlagLog.create({
      data: {
        measurementId,
        previousStatus: existing.qaqcStatus,
        newStatus: payload.qaqcStatus,
        reason: payload.reason,
        flaggedById: user.id,
      },
      include: {
        flaggedBy: { select: { fullName: true, role: true } },
      },
    });

    await this.auditService.log({
      user,
      action: 'FLAG_MEASUREMENT',
      entityType: 'Measurement',
      entityId: measurementId,
      beforeJson: { qaqcStatus: existing.qaqcStatus, rawValue: existing.rawValue },
      afterJson: { qaqcStatus: updated.qaqcStatus, rawValue: updated.rawValue },
      reason: payload.reason,
    });

    return { measurement: updated, flagLog };
  }
}
