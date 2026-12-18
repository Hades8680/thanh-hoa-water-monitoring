import { Injectable } from '@nestjs/common';
import {
  ComplaintStatus,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  MeasurementSource,
  QaqcStatus,
  StationStatus,
} from '@prisma/client';
import { calculateWqci, getUptimeStatus } from '@water/shared';
import {
  buildComplaintScope,
  buildIncidentScope,
  buildStationScope,
  parsePeriodDays,
} from '../../common/scope.helper';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { UtilitiesService } from '../utilities/utilities.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly utilitiesService: UtilitiesService,
  ) {}

  async getOverview(user: AuthUser, period?: string) {
    const days = parsePeriodDays(period);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const since30d = new Date(Date.now() - 30 * 24 * 3600 * 1000);

    const stationWhere = buildStationScope(user);
    const incidentWhere = buildIncidentScope(user);
    const complaintWhere = buildComplaintScope(user);

    const [stations, openIncidents, complaints, rankingResult] = await Promise.all([
      this.prisma.station.findMany({
        where: stationWhere,
        include: {
          plant: {
            include: {
              utility: { select: { id: true, code: true, name: true } },
            },
          },
          serviceZone: true,
          area: true,
          devices: true,
        },
      }),
      this.prisma.incident.findMany({
        where: {
          ...incidentWhere,
          workflowStatus: { not: IncidentWorkflowStatus.CLOSED },
        },
        include: {
          station: { select: { id: true, code: true, name: true } },
          plant: { select: { id: true, code: true, name: true } },
          utility: { select: { id: true, code: true, name: true } },
          area: { select: { id: true, code: true, name: true } },
          assignedToUser: { select: { id: true, fullName: true, role: true } },
          events: {
            where: {
              OR: [
                { action: { startsWith: 'Giao việc' } },
                { action: { startsWith: 'Hoàn tác giao việc' } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { actor: { select: { id: true, fullName: true, role: true } } },
          },
        },
        orderBy: [{ severity: 'asc' }, { updatedAt: 'desc' }], // RED before YELLOW alphabetically ('RED' < 'YELLOW')
      }),
      this.prisma.citizenComplaint.findMany({
        where: complaintWhere,
      }),
      this.utilitiesService.computeUtilitiesMetrics(user, period),
    ]);

    const stationIds = stations.map((s) => s.id);

    const [periodMeasurements, trend30dMeasurements, labResults] = await Promise.all([
      this.prisma.measurement.findMany({
        where: {
          stationId: { in: stationIds },
          source: MeasurementSource.INDEPENDENT_IOT,
          measuredAt: { gte: since },
        },
        select: {
          stationId: true,
          parameterCode: true,
          qaqcStatus: true,
          isCompliant: true,
          measuredAt: true,
          rawValue: true,
        },
      }),
      this.prisma.measurement.findMany({
        where: {
          stationId: { in: stationIds },
          source: MeasurementSource.INDEPENDENT_IOT,
          measuredAt: { gte: since30d },
        },
        select: {
          parameterCode: true,
          qaqcStatus: true,
          isCompliant: true,
          measuredAt: true,
        },
      }),
      this.prisma.labSampleResult.findMany({
        where: {
          sample: {
            sampledAt: { gte: since },
            ...(stationIds.length > 0 ? { stationId: { in: stationIds } } : {}),
          },
        },
        select: {
          parameterCode: true,
          isCompliant: true,
        },
      }),
    ]);

    // K1: Overall WQCI (excluding non-VALID QA/QC!)
    const k1 = calculateWqci([
      ...periodMeasurements.map((m) => ({
        parameterCode: m.parameterCode,
        qaqcStatus: m.qaqcStatus,
        isCompliant: m.isCompliant,
      })),
      ...labResults.map((r) => ({
        parameterCode: r.parameterCode,
        qaqcStatus: QaqcStatus.VALID,
        isCompliant: r.isCompliant,
      })),
    ]);

    // Per-station WQCI to determine service zone green status for K2
    const measByStation = new Map<string, typeof periodMeasurements>();
    for (const m of periodMeasurements) {
      const list = measByStation.get(m.stationId) ?? [];
      list.push(m);
      measByStation.set(m.stationId, list);
    }

    const openIncidentStationIds = new Set(
      openIncidents
        .filter(
          (i) =>
            i.category === IncidentCategory.PHYSICO_CHEMICAL ||
            i.category === IncidentCategory.MICROBIOLOGY,
        )
        .map((i) => i.stationId)
        .filter(Boolean),
    );

    const zoneMap = new Map<
      string,
      { name: string; population: number; statuses: string[] }
    >();

    const mapStations = stations.map((st) => {
      const stMeas = measByStation.get(st.id) ?? [];
      const stWqci = calculateWqci(
        stMeas.map((m) => ({
          parameterCode: m.parameterCode,
          qaqcStatus: m.qaqcStatus,
          isCompliant: m.isCompliant,
        })),
      );
      let displayStatus: 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA' = stWqci.status;
      if (st.status === StationStatus.NO_DATA || stMeas.length === 0) {
        displayStatus = 'NO_DATA';
      } else if (openIncidentStationIds.has(st.id)) {
        displayStatus = 'RED';
      } else if (st.status === StationStatus.SIGNAL_LOSS && displayStatus === 'GREEN') {
        displayStatus = 'YELLOW';
      }

      if (st.serviceZone) {
        const z = zoneMap.get(st.serviceZone.id) ?? {
          name: st.serviceZone.name,
          population: st.serviceZone.estimatedPopulation,
          statuses: [],
        };
        z.statuses.push(displayStatus);
        zoneMap.set(st.serviceZone.id, z);
      }

      return {
        id: st.id,
        code: st.code,
        name: st.name,
        lat: st.lat,
        lng: st.lng,
        stationStatus: st.status,
        qualityStatus: displayStatus,
        wqci: stWqci.score,
        utilityId: st.plant.utility.id,
        utilityName: st.plant.utility.name,
        plantName: st.plant.name,
        areaName: st.area.name,
        lastMeasuredAt: st.lastMeasuredAt,
        lastReceivedAt: st.lastReceivedAt,
      };
    });

    // K2: Population served in GREEN zones / total population (labeled Estimated)
    let totalPop = 0;
    let greenPop = 0;
    for (const z of zoneMap.values()) {
      totalPop += z.population;
      const isZoneGreen =
        z.statuses.some((s) => s === 'GREEN') && !z.statuses.includes('RED');
      if (isZoneGreen) {
        greenPop += z.population;
      }
    }
    const k2Percent =
      totalPop > 0 ? Number(((greenPop / totalPop) * 100).toFixed(1)) : null;

    // K3: Open threshold breach incidents (events, not raw records)
    const openQualityBreaches = openIncidents.filter(
      (i) =>
        i.category === IncidentCategory.PHYSICO_CHEMICAL ||
        i.category === IncidentCategory.MICROBIOLOGY,
    );

    // K5: Average station uptime (from devices on active monitoring stations, excluding uncommissioned NO_DATA)
    const activeDevices = stations
      .filter((s) => s.status !== StationStatus.NO_DATA)
      .flatMap((s) => s.devices);
    const k5Uptime =
      activeDevices.length > 0
        ? Number(
            (
              activeDevices.reduce((acc, d) => acc + d.uptimePercent30d, 0) /
              activeDevices.length
            ).toFixed(1),
          )
        : null;

    // Violating / non-compliant utilities count
    const violatingUtilities = rankingResult.items.filter((u) => u.hasViolation);

    // K9: Citizen complaints breakdown
    const k9 = {
      total: complaints.length,
      newCount: complaints.filter((c) => c.status === ComplaintStatus.NEW).length,
      inProgressCount: complaints.filter((c) => c.status === ComplaintStatus.IN_PROGRESS).length,
      resolvedCount: complaints.filter((c) => c.status === ComplaintStatus.RESOLVED).length,
    };

    // 30-day daily WQCI trend
    const dailyBuckets = new Map<
      string,
      Array<{ parameterCode: string; qaqcStatus: string; isCompliant: boolean }>
    >();
    for (const m of trend30dMeasurements) {
      const key = m.measuredAt.toISOString().slice(0, 10);
      const arr = dailyBuckets.get(key) ?? [];
      arr.push({
        parameterCode: m.parameterCode,
        qaqcStatus: m.qaqcStatus,
        isCompliant: m.isCompliant,
      });
      dailyBuckets.set(key, arr);
    }

    const trend30Days = Array.from(dailyBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, recs]) => {
        const res = calculateWqci(recs);
        return {
          date,
          label: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
          wqci: res.score,
          weightedWqci: res.weightedScore,
          validCount: res.validCount,
        };
      });

    // Bottom 5 worst utilities (sorted ascending by score)
    const bottom5Utilities = [...rankingResult.items]
      .sort((a, b) => a.score - b.score)
      .slice(0, 5);

    const latestReceived = stations
      .map((s) => s.lastReceivedAt?.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), 0);

    const enrichedOpenAlerts = openIncidents.map((inc) => {
      const latestEv = inc.events[0] ?? null;
      const latestAssignEv =
        inc.assignedToRole && latestEv && latestEv.action.startsWith('Giao việc') ? latestEv : null;
      const isAssignedToMe =
        inc.assignedToUserId === user.id || inc.assignedToRole === user.role;
      const { events: _events, ...rest } = inc;
      return {
        ...rest,
        isAssignedToMe,
        latestAssignment: latestAssignEv
          ? {
              assignedByName: latestAssignEv.actor?.fullName || 'Hệ thống tự động',
              assignedByRole: latestAssignEv.actor?.role || 'SYSTEM',
              assignedAt: latestAssignEv.createdAt,
              action: latestAssignEv.action,
              directiveNote: latestAssignEv.note,
            }
          : null,
      };
    });

    const myAssignedTasks = enrichedOpenAlerts.filter((i) => i.isAssignedToMe);

    return {
      period: period || '30d',
      updatedAt: new Date().toISOString(),
      latestDataReceivedAt: latestReceived > 0 ? new Date(latestReceived).toISOString() : null,
      kpis: {
        k1: {
          code: 'K1',
          label: 'Tuân thủ chất lượng nước (WQCI)',
          value: k1.score,
          weightedValue: k1.weightedScore,
          unit: '%',
          status: k1.status,
          validRecords: k1.validCount,
          excludedRecords: k1.excludedCount,
          thresholdNote: 'Xanh ≥ 98% · Vàng 95%–<98% · Đỏ < 95%',
        },
        k2: {
          code: 'K2',
          label: 'Dân số được cấp nước đạt chuẩn',
          value: k2Percent,
          greenPopulation: greenPop,
          totalPopulation: totalPop,
          isEstimated: true,
          unit: '%',
          status:
            k2Percent === null
              ? 'NO_DATA'
              : k2Percent >= 90
                ? 'GREEN'
                : k2Percent >= 75
                  ? 'YELLOW'
                  : 'RED',
          thresholdNote: 'Số ước tính theo vùng phục vụ',
        },
        k3: {
          code: 'K3',
          label: 'Sự kiện vượt ngưỡng đang mở',
          value: openQualityBreaches.length,
          totalOpenAlerts: openIncidents.length,
          redCount: openIncidents.filter((i) => i.severity === IncidentSeverity.RED).length,
          yellowCount: openIncidents.filter((i) => i.severity === IncidentSeverity.YELLOW).length,
          status: openQualityBreaches.length === 0 ? 'GREEN' : 'RED',
          thresholdNote: '0 sự kiện = Xanh (đếm theo sự kiện, không đếm từng bản ghi)',
        },
        k5: {
          code: 'K5',
          label: 'Trạm hoạt động (Uptime)',
          value: k5Uptime,
          onlineStations: stations.filter((s) => s.status === StationStatus.ONLINE).length,
          totalStations: stations.length,
          signalLossStations: stations.filter((s) => s.status === StationStatus.SIGNAL_LOSS).length,
          noDataStations: stations.filter((s) => s.status === StationStatus.NO_DATA).length,
          unit: '%',
          status: getUptimeStatus(k5Uptime),
          thresholdNote: 'Xanh ≥ 95%',
        },
        violatingUtilities: {
          code: 'VP',
          label: 'Đơn vị có dấu hiệu vi phạm / chưa tuân thủ',
          value: violatingUtilities.length,
          totalUtilities: rankingResult.items.length,
          status: violatingUtilities.length === 0 ? 'GREEN' : 'RED',
          thresholdNote: 'Gồm vượt ngưỡng, quá hạn nghĩa vụ hoặc lệch dữ liệu',
        },
        k9: {
          code: 'K9',
          label: 'Phản ánh của người dân',
          ...k9,
          status: k9.newCount > 0 ? 'YELLOW' : 'GREEN',
          thresholdNote: 'Nguồn: Đường dây nóng, Zalo OA, 1022',
        },
      },
      mapStations,
      myAssignedTasks,
      openAlerts: enrichedOpenAlerts.slice(0, 8),
      trend30Days,
      bottom5Utilities,
    };
  }
}
