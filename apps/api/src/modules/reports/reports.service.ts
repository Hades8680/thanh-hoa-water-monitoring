import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  EscalationLevel,
  FollowUpStatus,
  FollowUpType,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  InputChannel,
  LabSampleType,
  MeasurementSource,
  NotificationChannel,
  NotificationLevel,
  QaqcStatus,
  UserRole,
} from '@prisma/client';
import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import PDFDocument from 'pdfkit';
import {
  GROUP_A_PARAMETERS,
  evaluateCompliance,
  isK8Discrepancy,
  isMicrobiologyParameter,
} from '@water/shared';
import { buildUtilityScope } from '../../common/scope.helper';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { UtilitiesService } from '../utilities/utilities.service';

export interface CreateLabSampleDto {
  plantId: string;
  stationId?: string;
  sampleType: LabSampleType;
  sampledAt: string;
  labUnit: string;
  note?: string;
  inputChannel?: InputChannel;
  results: Array<{
    parameterCode: string;
    value?: number | null;
    textValue?: string | null;
  }>;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly utilitiesService: UtilitiesService,
  ) {}

  async listLabSamples(user: AuthUser) {
    const whereUtility =
      user.role === UserRole.UTILITY && user.utilityId ? { utilityId: user.utilityId } : {};

    return this.prisma.labSample.findMany({
      where: whereUtility,
      include: {
        plant: { select: { id: true, code: true, name: true } },
        utility: { select: { id: true, code: true, name: true } },
        station: { select: { id: true, code: true, name: true } },
        enteredBy: { select: { id: true, fullName: true, role: true } },
        results: true,
      },
      orderBy: { sampledAt: 'desc' },
      take: 60,
    });
  }

  async createLabSample(dto: CreateLabSampleDto, user: AuthUser) {
    const plant = await this.prisma.waterPlant.findUnique({
      where: { id: dto.plantId },
      include: { utility: true, area: true },
    });
    if (!plant) {
      throw new BadRequestException('Không tìm thấy nhà máy nước được chọn.');
    }

    if (user.role === UserRole.UTILITY) {
      if (user.utilityId && plant.utilityId !== user.utilityId) {
        throw new ForbiddenException('Đơn vị cấp nước chỉ được nhập mẫu của đơn vị mình.');
      }
      if (dto.sampleType === LabSampleType.EXTERNAL_INSPECTION) {
        throw new ForbiddenException('Chỉ Cơ quan y tế được nhập kết quả Ngoại kiểm.');
      }
    }

    const configs = await this.prisma.parameterConfig.findMany();
    const cfgMap = new Map(configs.map((c) => [c.code, c]));

    if (!dto.results || dto.results.length === 0) {
      throw new BadRequestException('Cần nhập ít nhất một chỉ tiêu xét nghiệm.');
    }

    const evaluatedResults = dto.results.map((r) => {
      const cfg = cfgMap.get(r.parameterCode);
      const isCompliant = evaluateCompliance({
        parameterCode: r.parameterCode,
        value: r.value ?? null,
        textValue: r.textValue ?? null,
        minValue: cfg?.minValue ?? null,
        maxValue: cfg?.maxValue ?? null,
        exclusiveMax: cfg?.exclusiveMax ?? false,
        textRule: cfg?.textRule ?? null,
      });
      return {
        parameterCode: r.parameterCode,
        value: r.value ?? null,
        textValue: r.textValue ?? null,
        unit: cfg?.unit ?? '–',
        isCompliant,
        appliedThresholdText: cfg?.thresholdDisplay ?? 'Theo quy chuẩn hiện hành',
      };
    });

    const overallCompliant = evaluatedResults.every((r) => r.isCompliant);
    const count = await this.prisma.labSample.count();
    const prefix =
      dto.sampleType === LabSampleType.EXTERNAL_INSPECTION ? 'LAB-NK' : 'LAB-NOI';
    const sampleCode = `${prefix}-2026-${String(count + 101).padStart(3, '0')}`;

    const sample = await this.prisma.labSample.create({
      data: {
        sampleCode,
        plantId: plant.id,
        utilityId: plant.utilityId,
        stationId: dto.stationId || null,
        sampleType: dto.sampleType,
        sampledAt: new Date(dto.sampledAt),
        receivedAt: new Date(),
        labUnit: dto.labUnit,
        enteredById: user.id,
        inputChannel: dto.inputChannel ?? InputChannel.MANUAL,
        overallCompliant,
        note: dto.note ?? null,
        results: { create: evaluatedResults },
      },
      include: {
        results: true,
        plant: true,
        utility: true,
      },
    });

    // PRD Sec 5.1: 1 failing lab sample triggers RED incident IMMEDIATELY!
    let createdIncident: any = null;
    if (!overallCompliant) {
      const failing = evaluatedResults.filter((r) => !r.isCompliant);
      const hasMicrobio = failing.some((r) => isMicrobiologyParameter(r.parameterCode));
      const primaryFail = failing[0];
      const incCount = await this.prisma.incident.count();
      const incCode = `SC-2026-${String(incCount + 1).padStart(3, '0')}`;
      const now = new Date();

      const summaryParts = failing
        .map(
          (f) =>
            `${cfgMap.get(f.parameterCode)?.name ?? f.parameterCode}: ${
              f.textValue ?? f.value
            } ${f.unit !== '–' ? f.unit : ''} (ngưỡng ${f.appliedThresholdText})`,
        )
        .join('; ');

      createdIncident = await this.prisma.incident.create({
        data: {
          code: incCode,
          stationId: dto.stationId || null,
          plantId: plant.id,
          utilityId: plant.utilityId,
          areaId: plant.areaId,
          category: hasMicrobio
            ? IncidentCategory.MICROBIOLOGY
            : IncidentCategory.PHYSICO_CHEMICAL,
          severity: IncidentSeverity.RED,
          workflowStatus: IncidentWorkflowStatus.NEW,
          escalationLevel: EscalationLevel.NONE,
          parameterCode: primaryFail.parameterCode,
          triggerSource: 'LAB_SAMPLE',
          triggerRecordId: sample.id,
          triggerSummary: `Mẫu phòng lab ${sampleCode} tại ${plant.name} vượt ngưỡng: ${summaryParts}.`,
          appliedThresholdText: primaryFail.appliedThresholdText,
          slaDeadlineAt: new Date(now.getTime() + 24 * 3600 * 1000),
          assignedToRole: hasMicrobio ? UserRole.HEALTH_AUTHORITY : UserRole.WATER_AUTHORITY,
          events: {
            create: {
              actorId: user.id,
              action: hasMicrobio
                ? `Tạo sự cố VI SINH ngay từ mẫu lab ${sampleCode} (bắt đầu đồng hồ xử lý 24 giờ)`
                : `Tạo sự cố hóa lý ngay từ mẫu lab ${sampleCode}`,
              toStatus: IncidentWorkflowStatus.NEW,
            },
          },
          notifications: {
            create: [
              {
                level: NotificationLevel.RED,
                channel: NotificationChannel.ZALO_OA,
                recipientRole: UserRole.CUSTOMER,
                recipientName: 'Khách hàng (UBND tỉnh)',
                message: `[ĐỎ] ${incCode}: Mẫu lab ${sampleCode} vượt ngưỡng tại ${plant.name}.`,
              },
              {
                level: NotificationLevel.RED,
                channel: NotificationChannel.SMS,
                recipientRole: hasMicrobio ? UserRole.HEALTH_AUTHORITY : UserRole.WATER_AUTHORITY,
                recipientName: hasMicrobio ? 'Cơ quan Y tế' : 'CQ Quản lý cấp nước',
                message: `[ĐỎ] ${incCode}: ${summaryParts}`,
              },
            ],
          },
          ...(hasMicrobio
            ? {
                followUps: {
                  create: [
                    {
                      utilityId: plant.utilityId,
                      stationId: dto.stationId || null,
                      type: FollowUpType.MICROBIO_RESERVOIR,
                      title: `Lấy mẫu vi sinh xác minh lại tại bể chứa (${incCode})`,
                      dueDate: new Date(now.getTime() + 24 * 3600 * 1000),
                      status: FollowUpStatus.PENDING,
                    },
                    {
                      utilityId: plant.utilityId,
                      stationId: dto.stationId || null,
                      type: FollowUpType.MICROBIO_TAP,
                      title: `Lấy mẫu vi sinh xác minh lại tại vòi hộ sử dụng (${incCode})`,
                      dueDate: new Date(now.getTime() + 24 * 3600 * 1000),
                      status: FollowUpStatus.PENDING,
                    },
                  ],
                },
              }
            : {}),
        },
      });
    }

    await this.auditService.log({
      user,
      action: 'CREATE_LAB_SAMPLE',
      entityType: 'LabSample',
      entityId: sampleCode,
      afterJson: {
        sampleType: sample.sampleType,
        overallCompliant,
        incidentCreated: createdIncident?.code ?? null,
      },
      reason: dto.note || `Nhập kết quả xét nghiệm (${dto.inputChannel ?? 'MANUAL'})`,
    });

    return {
      sample,
      incidentCreated: createdIncident,
    };
  }

  async generateLabExcelTemplate(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Mau_Nhap_Xet_Nghiem_NhomA');
    ws.columns = [
      { header: 'plantCode', key: 'plantCode', width: 18 },
      { header: 'sampleType', key: 'sampleType', width: 22 },
      { header: 'sampledAt', key: 'sampledAt', width: 22 },
      { header: 'labUnit', key: 'labUnit', width: 32 },
      { header: 'PH', key: 'PH', width: 10 },
      { header: 'TURBIDITY', key: 'TURBIDITY', width: 12 },
      { header: 'FREE_CHLORINE', key: 'FREE_CHLORINE', width: 15 },
      { header: 'TOTAL_COLIFORM', key: 'TOTAL_COLIFORM', width: 16 },
      { header: 'ECOLI', key: 'ECOLI', width: 10 },
      { header: 'COLOR', key: 'COLOR', width: 10 },
      { header: 'ODOR', key: 'ODOR', width: 20 },
      { header: 'ARSENIC', key: 'ARSENIC', width: 12 },
      { header: 'PERMANGANATE', key: 'PERMANGANATE', width: 15 },
      { header: 'AMMONIUM', key: 'AMMONIUM', width: 12 },
      { header: 'note', key: 'note', width: 30 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.addRow({
      plantCode: 'NMN-MATSON',
      sampleType: 'EXTERNAL_INSPECTION',
      sampledAt: new Date().toISOString(),
      labUnit: 'CDC Thanh Hóa',
      PH: 7.2,
      TURBIDITY: 0.65,
      FREE_CHLORINE: 0.5,
      TOTAL_COLIFORM: 0,
      ECOLI: 0,
      COLOR: 5,
      ODOR: 'Không có mùi lạ',
      ARSENIC: 0.002,
      PERMANGANATE: 0.9,
      AMMONIUM: 0.15,
      note: 'Mẫu ngoại kiểm mẫu Excel',
    });
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async importLabExcel(fileBuffer: Buffer, user: AuthUser) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fileBuffer as any);
    const ws = wb.worksheets[0];
    if (!ws) {
      throw new BadRequestException('File Excel không có worksheet hợp lệ.');
    }

    const headers: string[] = [];
    ws.getRow(1).eachCell((cell, colNumber) => {
      headers[colNumber] = String(cell.value ?? '').trim();
    });

    const plants = await this.prisma.waterPlant.findMany();
    const plantByCode = new Map(plants.map((p) => [p.code.toUpperCase(), p]));

    const created: any[] = [];
    const errors: string[] = [];

    for (let rowIdx = 2; rowIdx <= ws.rowCount; rowIdx++) {
      const row = ws.getRow(rowIdx);
      const record: Record<string, any> = {};
      row.eachCell((cell, colNumber) => {
        const key = headers[colNumber];
        if (key) record[key] = cell.value;
      });
      if (!record.plantCode) continue;

      const plant = plantByCode.get(String(record.plantCode).trim().toUpperCase());
      if (!plant) {
        errors.push(`Dòng ${rowIdx}: Không tìm thấy mã nhà máy "${record.plantCode}".`);
        continue;
      }

      const results = GROUP_A_PARAMETERS.map((def) => {
        const raw = record[def.code];
        if (def.textRule) {
          return {
            parameterCode: def.code,
            textValue: raw ? String(raw) : 'Không có mùi lạ',
          };
        }
        return {
          parameterCode: def.code,
          value: raw !== undefined && raw !== null && raw !== '' ? Number(raw) : null,
        };
      }).filter((r) => r.value !== null || r.textValue);

      try {
        const res = await this.createLabSample(
          {
            plantId: plant.id,
            sampleType:
              (record.sampleType as LabSampleType) ||
              (user.role === UserRole.UTILITY
                ? LabSampleType.INTERNAL_CHECK
                : LabSampleType.EXTERNAL_INSPECTION),
            sampledAt: record.sampledAt ? String(record.sampledAt) : new Date().toISOString(),
            labUnit: record.labUnit ? String(record.labUnit) : 'Phòng Xét nghiệm (Import Excel)',
            note: record.note ? String(record.note) : 'Nhập từ file Excel',
            inputChannel: InputChannel.EXCEL,
            results,
          },
          user,
        );
        created.push(res);
      } catch (e: any) {
        errors.push(`Dòng ${rowIdx}: ${e.message}`);
      }
    }

    return {
      importedCount: created.length,
      incidentsTriggered: created.filter((c) => c.incidentCreated).length,
      errors,
      items: created,
    };
  }

  async getK8Comparison(user: AuthUser) {
    const utilityWhere = buildUtilityScope(user);
    const utilities = await this.prisma.waterUtility.findMany({
      where: utilityWhere,
      include: { plants: { include: { stations: true } } },
    });
    const stationIds = utilities.flatMap((u) =>
      u.plants.flatMap((p) => p.stations.map((s) => s.id)),
    );

    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const [measurements, labSamples, paramConfigs] = await Promise.all([
      this.prisma.measurement.findMany({
        where: {
          stationId: { in: stationIds },
          measuredAt: { gte: since },
          qaqcStatus: QaqcStatus.VALID,
        },
        include: {
          station: {
            include: { plant: { include: { utility: { select: { id: true, name: true } } } } },
          },
        },
        orderBy: { measuredAt: 'desc' },
      }),
      this.prisma.labSample.findMany({
        where: {
          stationId: { in: stationIds },
          sampleType: LabSampleType.EXTERNAL_INSPECTION,
          sampledAt: { gte: new Date(Date.now() - 30 * 24 * 3600 * 1000) },
        },
        include: { results: true },
        orderBy: { sampledAt: 'desc' },
      }),
      this.prisma.parameterConfig.findMany(),
    ]);

    const cfgMap = new Map(paramConfigs.map((p) => [p.code, p]));
    const iotMap = new Map<string, (typeof measurements)[number]>();
    for (const m of measurements) {
      if (m.source === MeasurementSource.INDEPENDENT_IOT) {
        const bucket = Math.floor(m.measuredAt.getTime() / (15 * 60000));
        const key = `${m.stationId}:${m.parameterCode}:${bucket}`;
        if (!iotMap.has(key)) iotMap.set(key, m);
      }
    }

    const latestExternalByStationParam = new Map<string, number>();
    for (const ls of labSamples) {
      if (!ls.stationId) continue;
      for (const r of ls.results) {
        const k = `${ls.stationId}:${r.parameterCode}`;
        if (!latestExternalByStationParam.has(k) && r.value !== null) {
          latestExternalByStationParam.set(k, r.value);
        }
      }
    }

    const pairs: Array<{
      id: string;
      measuredAt: string;
      stationId: string;
      stationCode: string;
      stationName: string;
      utilityName: string;
      parameterCode: string;
      parameterName: string;
      unit: string;
      independentIotValue: number;
      selfReportedScadaValue: number;
      externalLabValue: number | null;
      absDiff: number;
      allowedLimit: number | null;
      isWarning: boolean;
    }> = [];

    for (const m of measurements) {
      if (m.source !== MeasurementSource.UTILITY_SCADA) continue;
      const bucket = Math.floor(m.measuredAt.getTime() / (15 * 60000));
      const key = `${m.stationId}:${m.parameterCode}:${bucket}`;
      const ind = iotMap.get(key);
      if (!ind) continue;

      const cfg = cfgMap.get(m.parameterCode);
      const check = isK8Discrepancy(
        m.parameterCode,
        ind.rawValue,
        m.rawValue,
        cfg?.deviceErrorMargin,
      );

      pairs.push({
        id: m.id,
        measuredAt: m.measuredAt.toISOString(),
        stationId: m.stationId,
        stationCode: m.station.code,
        stationName: m.station.name,
        utilityName: m.station.plant.utility.name,
        parameterCode: m.parameterCode,
        parameterName: cfg?.name ?? m.parameterCode,
        unit: m.unit,
        independentIotValue: ind.rawValue,
        selfReportedScadaValue: m.rawValue,
        externalLabValue:
          latestExternalByStationParam.get(`${m.stationId}:${m.parameterCode}`) ?? null,
        absDiff: check.absDiff,
        allowedLimit: check.limit,
        isWarning: check.isWarning,
      });
    }

    const sorted = pairs.sort((a, b) => Number(b.isWarning) - Number(a.isWarning)).slice(0, 60);
    const warningCount = pairs.filter((p) => p.isWarning).length;

    return {
      updatedAt: new Date().toISOString(),
      totalCompared: pairs.length,
      warningCount,
      warningRatePercent:
        pairs.length > 0 ? Number(((warningCount / pairs.length) * 100).toFixed(1)) : 0,
      items: sorted,
    };
  }

  async listFollowUps(user: AuthUser) {
    return this.prisma.followUpSchedule.findMany({
      where: user.role === UserRole.UTILITY && user.utilityId ? { utilityId: user.utilityId } : {},
      include: {
        incident: { select: { id: true, code: true, category: true, workflowStatus: true } },
        utility: { select: { id: true, code: true, name: true } },
        station: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
    });
  }

  async completeFollowUp(id: string, user: AuthUser) {
    const fu = await this.prisma.followUpSchedule.findUnique({ where: { id } });
    if (!fu) {
      throw new BadRequestException('Không tìm thấy lịch lấy mẫu hậu kiểm.');
    }
    if (user.role === UserRole.UTILITY && user.utilityId && fu.utilityId !== user.utilityId) {
      throw new ForbiddenException('Chỉ được xác nhận lịch hậu kiểm thuộc đơn vị mình.');
    }
    const updated = await this.prisma.followUpSchedule.update({
      where: { id },
      data: { status: FollowUpStatus.COMPLETED },
    });
    await this.auditService.log({
      user,
      action: 'COMPLETE_FOLLOW_UP',
      entityType: 'FollowUpSchedule',
      entityId: fu.id,
      beforeJson: { status: fu.status },
      afterJson: { status: FollowUpStatus.COMPLETED },
      reason: `Xác nhận hoàn thành lịch lấy mẫu hậu kiểm: ${fu.title}`,
    });
    return updated;
  }

  async getReportSummary(user: AuthUser, periodType: 'week' | 'month' | 'quarter' = 'month') {
    const periodMap = { week: '7d', month: '30d', quarter: 'quarter' };
    const ranking = await this.utilitiesService.computeUtilitiesMetrics(
      user,
      periodMap[periodType] || '30d',
    );
    const k8 = await this.getK8Comparison(user);
    const labs = await this.listLabSamples(user);

    const avgWqciList = ranking.items.filter((i) => i.wqci !== null);
    const avgWqci =
      avgWqciList.length > 0
        ? Number(
            (
              avgWqciList.reduce((acc, i) => acc + (i.wqci ?? 0), 0) / avgWqciList.length
            ).toFixed(2),
          )
        : null;

    return {
      periodType,
      periodLabel:
        periodType === 'week'
          ? 'Báo cáo Tuần (7 ngày gần nhất)'
          : periodType === 'quarter'
            ? 'Báo cáo Quý (90 ngày gần nhất)'
            : 'Báo cáo Tháng (30 ngày gần nhất)',
      generatedAt: new Date().toISOString(),
      provinceSummary: {
        utilitiesCount: ranking.items.length,
        avgWqci,
        violatingUtilitiesCount: ranking.items.filter((i) => i.hasViolation).length,
        openIncidentsTotal: ranking.items.reduce((s, i) => s + i.openIncidentsCount, 0),
        labSamplesCount: labs.length,
        labFailingCount: labs.filter((l) => !l.overallCompliant).length,
        k8WarningCount: k8.warningCount,
      },
      utilities: ranking.items,
    };
  }

  async exportExcelReport(
    user: AuthUser,
    periodType: 'week' | 'month' | 'quarter' = 'month',
  ): Promise<Buffer> {
    const report = await this.getReportSummary(user, periodType);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Dashboard Giám sát Nước sạch Thanh Hóa';
    wb.created = new Date();

    const wsSummary = wb.addWorksheet('Tong_Quan_Tinh');
    wsSummary.addRow(['BÁO CÁO GIÁM SÁT CHẤT LƯỢNG NƯỚC SẠCH TỈNH THANH HÓA']);
    wsSummary.addRow(['Kỳ báo cáo:', report.periodLabel]);
    wsSummary.addRow(['Thời điểm xuất:', new Date(report.generatedAt).toLocaleString('vi-VN')]);
    wsSummary.addRow(['Người xuất:', `${user.fullName} (${user.role})`]);
    wsSummary.addRow([]);
    wsSummary.addRow(['Chỉ tiêu tổng hợp', 'Giá trị']);
    wsSummary.addRow(['Số đơn vị cấp nước theo dõi', report.provinceSummary.utilitiesCount]);
    wsSummary.addRow([
      'WQCI trung bình toàn tỉnh (%)',
      report.provinceSummary.avgWqci ?? 'Không đủ dữ liệu',
    ]);
    wsSummary.addRow([
      'Số đơn vị có dấu hiệu vi phạm/chưa tuân thủ',
      report.provinceSummary.violatingUtilitiesCount,
    ]);
    wsSummary.addRow(['Tổng sự cố đang mở', report.provinceSummary.openIncidentsTotal]);
    wsSummary.addRow(['Số mẫu xét nghiệm trong kỳ', report.provinceSummary.labSamplesCount]);
    wsSummary.addRow(['Số mẫu không đạt chuẩn', report.provinceSummary.labFailingCount]);
    wsSummary.addRow(['Số cảnh báo lệch dữ liệu đa nguồn', report.provinceSummary.k8WarningCount]);
    wsSummary.getRow(1).font = { bold: true, size: 14 };
    wsSummary.getRow(6).font = { bold: true };
    wsSummary.columns = [{ width: 42 }, { width: 28 }];

    const wsRank = wb.addWorksheet('Xep_Hang_Don_Vi');
    wsRank.columns = [
      { header: 'Hạng', key: 'rank', width: 8 },
      { header: 'Mã đơn vị', key: 'code', width: 16 },
      { header: 'Tên đơn vị cấp nước', key: 'name', width: 36 },
      { header: 'Địa bàn', key: 'areaName', width: 18 },
      { header: 'Điểm (0-100)', key: 'score', width: 14 },
      { header: 'Chỉ số WQCI (%)', key: 'wqci', width: 16 },
      { header: 'Sự cố mở', key: 'openIncidentsCount', width: 12 },
      { header: 'MTTR (giờ)', key: 'mttrHours', width: 15 },
      { header: 'Tuân thủ nghĩa vụ (%)', key: 'k7Percent', width: 20 },
      { header: 'Tỷ lệ lệch dữ liệu (%)', key: 'k8DiscrepancyRate', width: 20 },
    ];
    wsRank.getRow(1).font = { bold: true };
    for (const u of report.utilities) {
      wsRank.addRow({
        rank: u.rank,
        code: u.code,
        name: u.name,
        areaName: u.areaName,
        score: u.score,
        wqci: u.wqci ?? 'Không đủ dữ liệu',
        openIncidentsCount: u.openIncidentsCount,
        mttrHours: u.mttrHours ?? '–',
        k7Percent: u.k7Percent,
        k8DiscrepancyRate: u.k8DiscrepancyRate,
      });
    }

    await this.auditService.log({
      user,
      action: 'EXPORT_REPORT',
      entityType: 'Report',
      entityId: `EXCEL_${periodType.toUpperCase()}`,
      afterJson: { format: 'xlsx', periodType, utilitiesCount: report.utilities.length },
      reason: `Xuất báo cáo định kỳ Excel (${report.periodLabel})`,
    });

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async exportPdfReport(
    user: AuthUser,
    periodType: 'week' | 'month' | 'quarter' = 'month',
  ): Promise<Buffer> {
    const report = await this.getReportSummary(user, periodType);

    const fontCandidates = [
      'C:\\Windows\\Fonts\\arial.ttf',
      'C:\\Windows\\Fonts\\tahoma.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      '/usr/share/fonts/dejavu/DejaVuSans.ttf',
    ];
    const unicodeFont = fontCandidates.find((p) => fs.existsSync(p));

    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 45, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (unicodeFont) {
        doc.font(unicodeFont);
      }

      doc
        .fontSize(15)
        .text('BÁO CÁO GIÁM SÁT CHẤT LƯỢNG NƯỚC SẠCH TỈNH THANH HÓA', { align: 'center' });
      doc.moveDown(0.4);
      doc.fontSize(11).text(report.periodLabel, { align: 'center' });
      doc
        .fontSize(9)
        .fillColor('#475569')
        .text(
          `Thời điểm xuất: ${new Date(report.generatedAt).toLocaleString('vi-VN')}  |  Người xuất: ${user.fullName}`,
          { align: 'center' },
        );
      doc.moveDown(1.2);

      doc.fillColor('#0f172a').fontSize(12).text('1. Tổng hợp toàn tỉnh (khớp dữ liệu Dashboard)');
      doc.moveDown(0.4);
      doc.fontSize(10);
      doc.text(`• Số đơn vị cấp nước theo dõi: ${report.provinceSummary.utilitiesCount}`);
      doc.text(
        `• Chỉ số tuân thủ chất lượng nước (WQCI trung bình): ${
          report.provinceSummary.avgWqci !== null
            ? `${report.provinceSummary.avgWqci}%`
            : 'Không đủ dữ liệu'
        }`,
      );
      doc.text(
        `• Đơn vị có dấu hiệu vi phạm / chưa tuân thủ: ${report.provinceSummary.violatingUtilitiesCount}`,
      );
      doc.text(`• Sự cố đang mở: ${report.provinceSummary.openIncidentsTotal}`);
      doc.text(
        `• Mẫu xét nghiệm trong kỳ: ${report.provinceSummary.labSamplesCount} (Không đạt: ${report.provinceSummary.labFailingCount})`,
      );
      doc.text(`• Cảnh báo lệch dữ liệu tự báo cáo: ${report.provinceSummary.k8WarningCount}`);
      doc.moveDown(1);

      doc.fontSize(12).text('2. Bảng xếp hạng đơn vị cấp nước (Thang điểm 0–100)');
      doc.moveDown(0.5);
      doc.fontSize(9);

      for (const u of report.utilities) {
        doc.text(
          `#${u.rank}  ${u.name} (${u.areaName}) — Điểm: ${u.score}/100 | WQCI: ${
            u.wqci !== null ? `${u.wqci}%` : 'Không đủ dữ liệu'
          } | Sự cố mở: ${u.openIncidentsCount} | Nghĩa vụ: ${u.k7Percent}% | Lệch DL: ${u.k8DiscrepancyRate}%`,
        );
        doc.moveDown(0.25);
      }

      doc.moveDown(1);
      doc
        .fontSize(8)
        .fillColor('#64748b')
        .text('Nguồn: Hệ thống Giám sát Chất lượng Nước sạch Tỉnh Thanh Hóa.');

      doc.end();
    });

    await this.auditService.log({
      user,
      action: 'EXPORT_REPORT',
      entityType: 'Report',
      entityId: `PDF_${periodType.toUpperCase()}`,
      afterJson: { format: 'pdf', periodType, utilitiesCount: report.utilities.length },
      reason: `Xuất báo cáo định kỳ PDF (${report.periodLabel})`,
    });

    return pdfBuffer;
  }
}
