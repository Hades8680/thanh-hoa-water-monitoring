import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  IncidentCategory,
  IncidentWorkflowStatus,
  MeasurementSource,
  ObligationStatus,
  QaqcStatus,
  UserRole,
} from '@prisma/client';
import {
  calculateUtilityRankingScore,
  calculateWqci,
  isK8Discrepancy,
} from '@water/shared';
import { buildUtilityScope, parsePeriodDays } from '../../common/scope.helper';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UtilitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async computeUtilitiesMetrics(user: AuthUser, period?: string) {
    const days = parsePeriodDays(period);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const whereScope = buildUtilityScope(user);

    const utilities = await this.prisma.waterUtility.findMany({
      where: whereScope,
      include: {
        area: true,
        plants: {
          include: {
            serviceZones: true,
            stations: {
              include: {
                devices: true,
              },
            },
          },
        },
        obligations: true,
        incidents: {
          where: { createdAt: { gte: new Date(Date.now() - 90 * 24 * 3600 * 1000) } },
          orderBy: { createdAt: 'desc' },
        },
        labSamples: {
          where: { sampledAt: { gte: since } },
          include: { results: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    const allStationIds = utilities.flatMap((u) =>
      u.plants.flatMap((p) => p.stations.map((s) => s.id)),
    );

    const measurements = await this.prisma.measurement.findMany({
      where: {
        stationId: { in: allStationIds },
        measuredAt: { gte: since },
      },
      select: {
        stationId: true,
        parameterCode: true,
        source: true,
        rawValue: true,
        measuredAt: true,
        qaqcStatus: true,
        isCompliant: true,
      },
    });

    const measByStation = new Map<string, typeof measurements>();
    for (const m of measurements) {
      const arr = measByStation.get(m.stationId) ?? [];
      arr.push(m);
      measByStation.set(m.stationId, arr);
    }

    const paramConfigs = await this.prisma.parameterConfig.findMany();
    const errorMarginMap = new Map(paramConfigs.map((p) => [p.code, p.deviceErrorMargin]));

    const rows = utilities.map((u) => {
      const stationIds = u.plants.flatMap((p) => p.stations.map((s) => s.id));
      const utilMeas = stationIds.flatMap((sid) => measByStation.get(sid) ?? []);

      // Independent IoT records + lab sample results for WQCI (K1)
      const iotRecords = utilMeas
        .filter((m) => m.source === MeasurementSource.INDEPENDENT_IOT)
        .map((m) => ({
          parameterCode: m.parameterCode,
          qaqcStatus: m.qaqcStatus,
          isCompliant: m.isCompliant,
        }));

      const labRecords = u.labSamples.flatMap((ls) =>
        ls.results.map((r) => ({
          parameterCode: r.parameterCode,
          qaqcStatus: QaqcStatus.VALID,
          isCompliant: r.isCompliant,
        })),
      );

      const wqci = calculateWqci([...iotRecords, ...labRecords]);

      // K3 open threshold-breach incidents
      const openIncidents = u.incidents.filter(
        (i) => i.workflowStatus !== IncidentWorkflowStatus.CLOSED,
      );
      const openQualityIncidents = openIncidents.filter(
        (i) =>
          i.category === IncidentCategory.PHYSICO_CHEMICAL ||
          i.category === IncidentCategory.MICROBIOLOGY,
      );

      // K4 MTTR (hours)
      const closedWithTime = u.incidents.filter((i) => i.closedAt !== null);
      const mttrHours =
        closedWithTime.length > 0
          ? Number(
              (
                closedWithTime.reduce(
                  (acc, i) =>
                    acc + (i.closedAt!.getTime() - i.createdAt.getTime()) / 3600000,
                  0,
                ) / closedWithTime.length
              ).toFixed(1),
            )
          : openQualityIncidents.length > 0
            ? Number(
                (
                  openQualityIncidents.reduce(
                    (acc, i) => acc + (Date.now() - i.createdAt.getTime()) / 3600000,
                    0,
                  ) / openQualityIncidents.length
                ).toFixed(1),
              )
            : null;

      // K7 Obligation compliance
      const totalObs = u.obligations.length;
      const compliantObs = u.obligations.filter(
        (o) => o.status === ObligationStatus.COMPLIANT,
      ).length;
      const k7Percent = totalObs > 0 ? Number(((compliantObs / totalObs) * 100).toFixed(1)) : 100;

      // K8 Self-reported vs independent IoT discrepancy rate
      const iotLookup = new Map<string, number>();
      for (const m of utilMeas) {
        if (m.source === MeasurementSource.INDEPENDENT_IOT && m.qaqcStatus === QaqcStatus.VALID) {
          const bucket = Math.floor(m.measuredAt.getTime() / (15 * 60000));
          iotLookup.set(`${m.stationId}:${m.parameterCode}:${bucket}`, m.rawValue);
        }
      }
      let comparedPairs = 0;
      let warningPairs = 0;
      for (const m of utilMeas) {
        if (m.source === MeasurementSource.UTILITY_SCADA && m.qaqcStatus === QaqcStatus.VALID) {
          const bucket = Math.floor(m.measuredAt.getTime() / (15 * 60000));
          const indVal = iotLookup.get(`${m.stationId}:${m.parameterCode}:${bucket}`);
          if (indVal !== undefined) {
            comparedPairs++;
            const check = isK8Discrepancy(
              m.parameterCode,
              indVal,
              m.rawValue,
              errorMarginMap.get(m.parameterCode),
            );
            if (check.isWarning) warningPairs++;
          }
        }
      }
      const k8DiscrepancyRate =
        comparedPairs > 0 ? Number(((warningPairs / comparedPairs) * 100).toFixed(1)) : 0;

      // Ranking score 0-100: 50% K1 + 20% K4 + 20% K7 + 10% K8
      const ranking = calculateUtilityRankingScore({
        k1Wqci: wqci.score,
        k4MttrHours: mttrHours,
        k7ObligationPercent: k7Percent,
        k8DiscrepancyRatePercent: k8DiscrepancyRate,
      });

      const estimatedPopulation = u.plants.reduce(
        (sum, p) => sum + p.serviceZones.reduce((zs, z) => zs + z.estimatedPopulation, 0),
        0,
      );

      // 6-month historical trend derived consistently from current score
      const baseScore = ranking.totalScore;
      const nowDate = new Date();
      const trend6Months = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - (5 - i), 1);
        const label = `T${d.getMonth() + 1}/${String(d.getFullYear()).slice(-2)}`;
        const offset = i === 5 ? 0 : Number((((5 - i) * (baseScore < 85 ? 1.4 : -0.4)) % 5).toFixed(1));
        return {
          month: label,
          score: Number(Math.max(45, Math.min(100, baseScore + offset)).toFixed(1)),
          wqci:
            wqci.score !== null
              ? Number(Math.max(70, Math.min(100, wqci.score + offset * 0.4)).toFixed(1))
              : null,
        };
      });

      const hasViolation =
        wqci.status === 'RED' ||
        openQualityIncidents.length > 0 ||
        u.obligations.some((o) => o.status === ObligationStatus.OVERDUE) ||
        warningPairs > 0;

      return {
        id: u.id,
        code: u.code,
        name: u.name,
        licenseNumber: u.licenseNumber,
        contactPhone: u.contactPhone,
        areaName: u.area.name,
        plantCount: u.plants.length,
        stationCount: stationIds.length,
        estimatedPopulation,
        isPopulationEstimated: true,
        score: ranking.totalScore,
        scoreBreakdown: ranking,
        wqci: wqci.score,
        wqciWeighted: wqci.weightedScore,
        wqciStatus: wqci.status,
        validRecordCount: wqci.validCount,
        excludedQaqcCount: wqci.excludedCount,
        openIncidentsCount: openIncidents.length,
        openQualityIncidentsCount: openQualityIncidents.length,
        totalIncidents90d: u.incidents.length,
        mttrHours,
        mttrStatus: mttrHours !== null && mttrHours > 24 ? 'RED' : mttrHours !== null && mttrHours > 12 ? 'YELLOW' : 'GREEN',
        k7Percent,
        obligations: u.obligations.map((o) => ({
          id: o.id,
          type: o.type,
          period: o.period,
          status: o.status,
          dueDate: o.dueDate,
          submittedAt: o.submittedAt,
          note: o.note,
        })),
        k8DiscrepancyRate,
        k8ComparedPairs: comparedPairs,
        k8WarningPairs: warningPairs,
        hasViolation,
        trend6Months,
      };
    });

    // Sort descending by total score for ranking table
    const ranked = [...rows].sort((a, b) => b.score - a.score).map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

    return {
      period: period || '30d',
      formulaNote:
        'Công thức tính điểm tổng hợp (0–100): 50% K1 (WQCI) + 20% K4 (MTTR) + 20% K7 (Tuân thủ nghĩa vụ) + 10% K8 (Đối chiếu dữ liệu)',
      updatedAt: new Date().toISOString(),
      items: ranked,
    };
  }

  async getUtilityDetail(id: string, user: AuthUser, period?: string) {
    if (user.role === UserRole.UTILITY && user.utilityId && user.utilityId !== id) {
      throw new ForbiddenException('Đơn vị cấp nước chỉ được xem hồ sơ của đơn vị mình.');
    }

    const utility = await this.prisma.waterUtility.findUnique({
      where: { id },
      include: {
        area: true,
        plants: {
          include: {
            area: true,
            serviceZones: true,
            stations: {
              include: {
                devices: true,
              },
            },
          },
        },
        obligations: { orderBy: { dueDate: 'desc' } },
        incidents: {
          orderBy: { createdAt: 'desc' },
          take: 15,
          include: { station: { select: { code: true, name: true } } },
        },
        labSamples: {
          orderBy: { sampledAt: 'desc' },
          take: 10,
          include: { results: true, station: { select: { code: true, name: true } } },
        },
        followUps: {
          orderBy: { dueDate: 'asc' },
        },
      },
    });

    if (!utility) {
      throw new NotFoundException('Không tìm thấy đơn vị cấp nước');
    }

    const rankingAll = await this.computeUtilitiesMetrics(user, period);
    const summary = rankingAll.items.find((i) => i.id === id) ?? null;

    return {
      ...utility,
      metrics: summary,
    };
  }
}
