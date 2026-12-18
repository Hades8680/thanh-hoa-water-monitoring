import 'dotenv/config';
import {
  ComplaintChannel,
  ComplaintStatus,
  DeviceStatus,
  EscalationLevel,
  FollowUpStatus,
  FollowUpType,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  InputChannel,
  LabSampleType,
  MaintenanceStatus,
  MaintenanceType,
  MeasurementSource,
  NotificationChannel,
  NotificationLevel,
  ObligationStatus,
  ObligationType,
  PrismaClient,
  QaqcStatus,
  StationStatus,
  StationType,
  UserRole,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  GROUP_A_PARAMETERS,
  ParameterCode,
  evaluateCompliance,
} from '@water/shared';

const prisma = new PrismaClient();

// Deterministic PRNG for repeatable demo data
function mulberry32(seed: number) {
  let a = seed;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCirclePolygon(lat: number, lng: number, radiusDeg = 0.035) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    pts.push([
      Number((lat + Math.sin(angle) * radiusDeg * 0.85).toFixed(5)),
      Number((lng + Math.cos(angle) * radiusDeg).toFixed(5)),
    ]);
  }
  return pts;
}

const ADDITIONAL_UTILITY_ACCOUNTS = [
  {
    utilityCode: 'UTL-THWACO',
    email: 'capnuoc.thanhhoa@thanhhoa.gov.vn',
    fullName: 'Ông Nguyễn Minh Quân',
    title: 'Phó Giám đốc Kỹ thuật — Cấp nước Thanh Hóa',
  },
  {
    utilityCode: 'UTL-SAMSON',
    email: 'capnuoc.samson@thanhhoa.gov.vn',
    fullName: 'Ông Lê Văn Hải',
    title: 'Giám đốc — Chi nhánh Cấp nước Sầm Sơn',
  },
  {
    utilityCode: 'UTL-BIMSON',
    email: 'capnuoc.bimson@thanhhoa.gov.vn',
    fullName: 'Ông Trịnh Quốc Dũng',
    title: 'Phó Giám đốc Kỹ thuật — Cấp nước Bỉm Sơn',
  },
  {
    utilityCode: 'UTL-HOANGHOA',
    email: 'capnuoc.hoanghoa@thanhhoa.gov.vn',
    fullName: 'Ông Đỗ Thành Nam',
    title: 'Phó Giám đốc — Cấp nước Nông thôn Hoằng Hóa',
  },
  {
    utilityCode: 'UTL-QUANGXUONG',
    email: 'capnuoc.quangxuong@thanhhoa.gov.vn',
    fullName: 'Bà Phạm Thị Hương',
    title: 'Trưởng phòng Kỹ thuật — Cấp nước Quảng Xương',
  },
  {
    utilityCode: 'UTL-THOXUAN',
    email: 'capnuoc.thoxuan@thanhhoa.gov.vn',
    fullName: 'Ông Bùi Văn Long',
    title: 'Giám đốc — Xí nghiệp Cấp nước Thọ Xuân',
  },
];

async function ensureUtilityAccounts(passwordHash?: string) {
  const utilities = await prisma.waterUtility.findMany({
    select: { id: true, code: true, areaId: true },
  });
  const byCode = new Map(utilities.map((u) => [u.code, u]));
  const hash = passwordHash ?? (await bcrypt.hash('Password@123', 10));

  let createdCount = 0;
  for (const spec of ADDITIONAL_UTILITY_ACCOUNTS) {
    const utility = byCode.get(spec.utilityCode);
    if (!utility) continue;

    const existing = await prisma.user.findUnique({ where: { email: spec.email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email: spec.email,
          passwordHash: hash,
          fullName: spec.fullName,
          title: spec.title,
          role: UserRole.UTILITY,
          utilityId: utility.id,
          areaId: utility.areaId,
        },
      });
      createdCount += 1;
    }
  }

  // Backfill assignedToUserId for open incidents already assigned to UTILITY without a linked user
  const unassignedUtilityIncidents = await prisma.incident.findMany({
    where: {
      assignedToRole: UserRole.UTILITY,
      assignedToUserId: null,
      workflowStatus: { not: IncidentWorkflowStatus.CLOSED },
    },
    select: { id: true, utilityId: true },
  });

  if (unassignedUtilityIncidents.length > 0) {
    const utilityUsers = await prisma.user.findMany({
      where: { role: UserRole.UTILITY, isActive: true, utilityId: { not: null } },
      select: { id: true, utilityId: true },
    });
    const userByUtilityId = new Map(utilityUsers.map((u) => [u.utilityId!, u.id]));
    for (const inc of unassignedUtilityIncidents) {
      const uid = userByUtilityId.get(inc.utilityId);
      if (uid) {
        await prisma.incident.update({
          where: { id: inc.id },
          data: { assignedToUserId: uid },
        });
      }
    }
  }

  if (createdCount > 0) {
    console.log(`Ensured utility accounts: created ${createdCount} new water utility user(s).`);
  }
}

async function main() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0 && process.env.FORCE_RESEED !== 'true') {
    await ensureUtilityAccounts();
    console.log('Seed skipped: database already initialized (utility accounts verified).');
    return;
  }

  console.log('Seeding Thanh Hoa Clean Water Monitoring database...');
  const rand = mulberry32(20261215);
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000);
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000);
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 3600 * 1000);
  const daysFromNow = (d: number) => new Date(now.getTime() + d * 24 * 3600 * 1000);

  // Clean existing tables in dependency order if FORCE_RESEED
  await prisma.auditLog.deleteMany();
  await prisma.citizenComplaint.deleteMany();
  await prisma.followUpSchedule.deleteMany();
  await prisma.alertNotification.deleteMany();
  await prisma.incidentEventLog.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.obligationRecord.deleteMany();
  await prisma.labSampleResult.deleteMany();
  await prisma.labSample.deleteMany();
  await prisma.maintenanceTicket.deleteMany();
  await prisma.measurementFlagLog.deleteMany();
  await prisma.measurement.deleteMany();
  await prisma.device.deleteMany();
  await prisma.station.deleteMany();
  await prisma.serviceZone.deleteMany();
  await prisma.waterPlant.deleteMany();
  await prisma.user.deleteMany();
  await prisma.waterUtility.deleteMany();
  await prisma.administrativeArea.deleteMany();
  await prisma.parameterConfig.deleteMany();

  // 1. Parameter Configs (Group A — draft thresholds per PRD 3.1)
  for (const param of GROUP_A_PARAMETERS) {
    await prisma.parameterConfig.create({
      data: {
        code: param.code,
        name: param.name,
        group: param.group,
        unit: param.unit,
        sourceType: param.sourceType,
        minValue: param.minValue,
        maxValue: param.maxValue,
        exclusiveMax: param.exclusiveMax ?? false,
        textRule: param.textRule ?? null,
        thresholdDisplay: param.thresholdDisplay,
        wqciWeight: param.wqciWeight,
        deviceErrorMargin: param.deviceErrorMargin,
        sensorMinRange: param.sensorMinRange ?? null,
        sensorMaxRange: param.sensorMaxRange ?? null,
        isDraft: true,
      },
    });
  }

  // 2. Administrative Areas (Thanh Hoa)
  const areaSpecs = [
    { code: 'TH-TP', name: 'TP. Thanh Hóa', centerLat: 19.8067, centerLng: 105.7852 },
    { code: 'TH-SS', name: 'TP. Sầm Sơn', centerLat: 19.7448, centerLng: 105.9016 },
    { code: 'TH-BS', name: 'TX. Bỉm Sơn', centerLat: 20.0806, centerLng: 105.8608 },
    { code: 'TH-NS', name: 'TX. Nghi Sơn', centerLat: 19.4508, centerLng: 105.7745 },
    { code: 'TH-HH', name: 'Huyện Hoằng Hóa', centerLat: 19.855, centerLng: 105.858 },
    { code: 'TH-QX', name: 'Huyện Quảng Xương', centerLat: 19.6752, centerLng: 105.7988 },
    { code: 'TH-TX', name: 'Huyện Thọ Xuân', centerLat: 19.9325, centerLng: 105.4955 },
    { code: 'TH-DS', name: 'Huyện Đông Sơn', centerLat: 19.8056, centerLng: 105.7145 },
  ];

  const areaMap: Record<string, string> = {};
  for (const a of areaSpecs) {
    const rec = await prisma.administrativeArea.create({
      data: {
        ...a,
        boundaryJson: makeCirclePolygon(a.centerLat, a.centerLng, 0.045),
      },
    });
    areaMap[a.code] = rec.id;
  }

  // 3. Water Utilities
  const utilitySpecs = [
    {
      code: 'UTL-THWACO',
      name: 'Công ty CP Cấp nước Thanh Hóa',
      licenseNumber: 'GP-TH-001/2022',
      contactPhone: '0237 3852 119',
      contactEmail: 'vanhanh@thwaco.vn',
      areaCode: 'TH-TP',
    },
    {
      code: 'UTL-SAMSON',
      name: 'Chi nhánh Cấp nước Sầm Sơn',
      licenseNumber: 'GP-TH-004/2023',
      contactPhone: '0237 3821 445',
      contactEmail: 'samson@thwaco.vn',
      areaCode: 'TH-SS',
    },
    {
      code: 'UTL-BIMSON',
      name: 'Công ty TNHH Cấp nước Bỉm Sơn',
      licenseNumber: 'GP-TH-007/2021',
      contactPhone: '0237 3770 882',
      contactEmail: 'kt@capnuocbimson.vn',
      areaCode: 'TH-BS',
    },
    {
      code: 'UTL-NGHISON',
      name: 'Công ty CP Cấp nước KKT Nghi Sơn',
      licenseNumber: 'GP-TH-012/2023',
      contactPhone: '0237 3611 900',
      contactEmail: 'vanhanh@capnuocnghison.vn',
      areaCode: 'TH-NS',
    },
    {
      code: 'UTL-HOANGHOA',
      name: 'Trung tâm Cấp nước Nông thôn Hoằng Hóa',
      licenseNumber: 'GP-TH-018/2022',
      contactPhone: '0237 3865 210',
      contactEmail: 'cnhoanghoa@thanhhoa.vn',
      areaCode: 'TH-HH',
    },
    {
      code: 'UTL-QUANGXUONG',
      name: 'Công ty TNHH Cấp nước Quảng Xương',
      licenseNumber: 'GP-TH-021/2022',
      contactPhone: '0237 3863 512',
      contactEmail: 'quangxuongwater@gmail.com',
      areaCode: 'TH-QX',
    },
    {
      code: 'UTL-THOXUAN',
      name: 'Xí nghiệp Cấp nước Thọ Xuân',
      licenseNumber: 'GP-TH-025/2024',
      contactPhone: '0237 3833 108',
      contactEmail: 'thoxuanwater@thanhhoa.vn',
      areaCode: 'TH-TX',
    },
  ];

  const utilityMap: Record<string, string> = {};
  for (const u of utilitySpecs) {
    const rec = await prisma.waterUtility.create({
      data: {
        code: u.code,
        name: u.name,
        licenseNumber: u.licenseNumber,
        contactPhone: u.contactPhone,
        contactEmail: u.contactEmail,
        areaId: areaMap[u.areaCode],
      },
    });
    utilityMap[u.code] = rec.id;
  }

  // 4. Water Plants & Service Zones
  const plantSpecs = [
    {
      code: 'NMN-MATSON',
      name: 'Nhà máy nước Mật Sơn',
      utilityCode: 'UTL-THWACO',
      areaCode: 'TH-TP',
      capacityM3Day: 75000,
      lat: 19.7945,
      lng: 105.7742,
      zoneCode: 'VP-TP-NAM',
      zoneName: 'Vùng phục vụ Nam TP. Thanh Hóa & Đông Sơn',
      population: 265000,
    },
    {
      code: 'NMN-HAMRONG',
      name: 'Nhà máy nước Hàm Rồng',
      utilityCode: 'UTL-THWACO',
      areaCode: 'TH-TP',
      capacityM3Day: 45000,
      lat: 19.8392,
      lng: 105.7921,
      zoneCode: 'VP-TP-BAC',
      zoneName: 'Vùng phục vụ Bắc TP. Thanh Hóa',
      population: 155000,
    },
    {
      code: 'NMN-SAMSON',
      name: 'Nhà máy nước Sầm Sơn',
      utilityCode: 'UTL-SAMSON',
      areaCode: 'TH-SS',
      capacityM3Day: 25000,
      lat: 19.7512,
      lng: 105.8915,
      zoneCode: 'VP-SAMSON',
      zoneName: 'Vùng phục vụ Đô thị biển Sầm Sơn',
      population: 112000,
    },
    {
      code: 'NMN-BIMSON',
      name: 'Nhà máy nước Bỉm Sơn',
      utilityCode: 'UTL-BIMSON',
      areaCode: 'TH-BS',
      capacityM3Day: 22000,
      lat: 20.0782,
      lng: 105.854,
      zoneCode: 'VP-BIMSON',
      zoneName: 'Vùng phục vụ TX. Bỉm Sơn & KCN Bỉm Sơn',
      population: 78000,
    },
    {
      code: 'NMN-NGHISON',
      name: 'Nhà máy nước KKT Nghi Sơn',
      utilityCode: 'UTL-NGHISON',
      areaCode: 'TH-NS',
      capacityM3Day: 60000,
      lat: 19.442,
      lng: 105.768,
      zoneCode: 'VP-NGHISON',
      zoneName: 'Vùng phục vụ TX. Nghi Sơn & KKT Nghi Sơn',
      population: 138000,
    },
    {
      code: 'NMN-HOANGHOA',
      name: 'Nhà máy nước Hoằng Hóa',
      utilityCode: 'UTL-HOANGHOA',
      areaCode: 'TH-HH',
      capacityM3Day: 18000,
      lat: 19.8595,
      lng: 105.862,
      zoneCode: 'VP-HOANGHOA',
      zoneName: 'Vùng phục vụ Trung tâm huyện Hoằng Hóa',
      population: 84000,
    },
    {
      code: 'NMN-QUANGXUONG',
      name: 'Nhà máy nước Quảng Xương',
      utilityCode: 'UTL-QUANGXUONG',
      areaCode: 'TH-QX',
      capacityM3Day: 15000,
      lat: 19.679,
      lng: 105.792,
      zoneCode: 'VP-QUANGXUONG',
      zoneName: 'Vùng phục vụ Thị trấn Tân Phong & ven biển',
      population: 62000,
    },
    {
      code: 'NMN-THOXUAN',
      name: 'Nhà máy nước Thọ Xuân',
      utilityCode: 'UTL-THOXUAN',
      areaCode: 'TH-TX',
      capacityM3Day: 16000,
      lat: 19.936,
      lng: 105.501,
      zoneCode: 'VP-THOXUAN',
      zoneName: 'Vùng phục vụ Thị trấn Thọ Xuân & Lam Sơn',
      population: 58000,
    },
  ];

  const plantMap: Record<string, string> = {};
  const zoneMap: Record<string, string> = {};
  for (const p of plantSpecs) {
    const plant = await prisma.waterPlant.create({
      data: {
        code: p.code,
        name: p.name,
        utilityId: utilityMap[p.utilityCode],
        areaId: areaMap[p.areaCode],
        capacityM3Day: p.capacityM3Day,
        lat: p.lat,
        lng: p.lng,
      },
    });
    plantMap[p.code] = plant.id;

    const zone = await prisma.serviceZone.create({
      data: {
        code: p.zoneCode,
        name: p.zoneName,
        plantId: plant.id,
        areaId: areaMap[p.areaCode],
        estimatedPopulation: p.population,
        isPopulationEstimated: true,
        polygonJson: makeCirclePolygon(p.lat, p.lng, 0.032),
      },
    });
    zoneMap[p.zoneCode] = zone.id;
  }

  // 5. Users (6 PRD roles)
  const defaultHash = await bcrypt.hash('Password@123', 10);
  const userSpecs = [
    {
      email: 'khachhang@thanhhoa.gov.vn',
      fullName: 'Ông Nguyễn Văn Hùng',
      title: 'Phó Chủ tịch UBND tỉnh Thanh Hóa',
      role: UserRole.CUSTOMER,
      utilityId: null,
      areaId: null,
    },
    {
      email: 'quanlynuoc@thanhhoa.gov.vn',
      fullName: 'Bà Trần Thị Lan',
      title: 'Trưởng phòng Hạ tầng Kỹ thuật — Sở Xây dựng',
      role: UserRole.WATER_AUTHORITY,
      utilityId: null,
      areaId: null,
    },
    {
      email: 'yte@thanhhoa.gov.vn',
      fullName: 'BS. Lê Minh Tuấn',
      title: 'Khoa Sức khỏe Môi trường — CDC Thanh Hóa',
      role: UserRole.HEALTH_AUTHORITY,
      utilityId: null,
      areaId: null,
    },
    {
      email: 'vanhanh@thanhhoa.gov.vn',
      fullName: 'KS. Phạm Quốc Bảo',
      title: 'Kỹ sư trưởng — Trung tâm Vận hành IoT',
      role: UserRole.OPERATOR,
      utilityId: null,
      areaId: null,
    },
    {
      email: 'capnuoc.nghison@thanhhoa.gov.vn',
      fullName: 'Ông Vũ Đức Thắng',
      title: 'Phó Giám đốc Kỹ thuật — Cấp nước KKT Nghi Sơn',
      role: UserRole.UTILITY,
      utilityId: utilityMap['UTL-NGHISON'],
      areaId: areaMap['TH-NS'],
    },
    {
      email: 'diaban.hoanghoa@thanhhoa.gov.vn',
      fullName: 'Bà Hoàng Thị Mai',
      title: 'Chuyên viên Kinh tế Hạ tầng — UBND huyện Hoằng Hóa',
      role: UserRole.AREA_OFFICER,
      utilityId: null,
      areaId: areaMap['TH-HH'],
    },
  ];

  const userByRole: Record<string, string> = {};
  for (const u of userSpecs) {
    const rec = await prisma.user.create({
      data: {
        email: u.email,
        passwordHash: defaultHash,
        fullName: u.fullName,
        title: u.title,
        role: u.role,
        utilityId: u.utilityId,
        areaId: u.areaId,
      },
    });
    userByRole[u.role] = rec.id;
  }

  await ensureUtilityAccounts(defaultHash);

  // 6. Monitoring Stations & Devices (14 stations covering all PRD edge cases)
  type StationScenario =
    | 'HEALTHY'
    | 'CHLORINE_BREACH_ACTIVE'
    | 'TURBIDITY_WARNING'
    | 'MICROBIO_PLANT'
    | 'SIGNAL_LOSS'
    | 'QAQC_ISSUES'
    | 'K8_DISCREPANCY'
    | 'NO_DATA';

  const stationSpecs: Array<{
    code: string;
    name: string;
    type: StationType;
    plantCode: string;
    zoneCode: string;
    areaCode: string;
    lat: number;
    lng: number;
    status: StationStatus;
    scenario: StationScenario;
    deviceSerial: string;
    deviceModel: string;
    isLegalDevice: boolean;
    uptime: number;
    calExpDays: number;
    signalLossReason?: string;
  }> = [
    {
      code: 'TRAM-MS-01',
      name: 'Trạm Đầu nguồn NMN Mật Sơn',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-MATSON',
      zoneCode: 'VP-TP-NAM',
      areaCode: 'TH-TP',
      lat: 19.7962,
      lng: 105.7768,
      status: StationStatus.ONLINE,
      scenario: 'HEALTHY',
      deviceSerial: 'IOT-TH-2025-001',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: true,
      uptime: 99.6,
      calExpDays: 140,
    },
    {
      code: 'TRAM-MS-02',
      name: 'Trạm Cuối mạng P. Đông Vệ',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-MATSON',
      zoneCode: 'VP-TP-NAM',
      areaCode: 'TH-DS',
      lat: 19.7885,
      lng: 105.7522,
      status: StationStatus.ONLINE,
      scenario: 'HEALTHY',
      deviceSerial: 'IOT-TH-2025-002',
      deviceModel: 'Endress+Hauser Liquiline CM444',
      isLegalDevice: true,
      uptime: 98.9,
      calExpDays: 95,
    },
    {
      code: 'TRAM-HR-01',
      name: 'Trạm NMN Hàm Rồng — Cửa ra',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-HAMRONG',
      zoneCode: 'VP-TP-BAC',
      areaCode: 'TH-TP',
      lat: 19.8355,
      lng: 105.796,
      status: StationStatus.ONLINE,
      scenario: 'HEALTHY',
      deviceSerial: 'IOT-TH-2025-003',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: true,
      uptime: 99.2,
      calExpDays: 112,
    },
    {
      code: 'TRAM-SS-01',
      name: 'Trạm Trung tâm TP. Sầm Sơn',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-SAMSON',
      zoneCode: 'VP-SAMSON',
      areaCode: 'TH-SS',
      lat: 19.7425,
      lng: 105.9045,
      status: StationStatus.ONLINE,
      scenario: 'HEALTHY',
      deviceSerial: 'IOT-TH-2025-004',
      deviceModel: 'Swan AMI Trides',
      isLegalDevice: true,
      uptime: 98.4,
      calExpDays: 68,
    },
    {
      code: 'TRAM-BS-01',
      name: 'Trạm Độc lập TX. Bỉm Sơn',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-BIMSON',
      zoneCode: 'VP-BIMSON',
      areaCode: 'TH-BS',
      lat: 20.0842,
      lng: 105.8625,
      status: StationStatus.ONLINE,
      scenario: 'K8_DISCREPANCY',
      deviceSerial: 'IOT-TH-2025-005',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: true,
      uptime: 96.5,
      calExpDays: 18, // <= 30 days warning!
    },
    {
      code: 'TRAM-BS-02',
      name: 'Trạm KCN Bỉm Sơn Bắc',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-BIMSON',
      zoneCode: 'VP-BIMSON',
      areaCode: 'TH-BS',
      lat: 20.0955,
      lng: 105.871,
      status: StationStatus.ONLINE,
      scenario: 'QAQC_ISSUES',
      deviceSerial: 'IOT-TH-2025-006',
      deviceModel: 'YSI IQ SensorNet 2020',
      isLegalDevice: false,
      uptime: 94.1,
      calExpDays: 24, // <= 30 days warning
    },
    {
      code: 'TRAM-NS-01',
      name: 'Trạm Đầu nguồn NMN Nghi Sơn',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-NGHISON',
      zoneCode: 'VP-NGHISON',
      areaCode: 'TH-NS',
      lat: 19.4465,
      lng: 105.7712,
      status: StationStatus.ONLINE,
      scenario: 'K8_DISCREPANCY',
      deviceSerial: 'IOT-TH-2025-007',
      deviceModel: 'Endress+Hauser Liquiline CM444',
      isLegalDevice: true,
      uptime: 97.2,
      calExpDays: 84,
    },
    {
      code: 'TRAM-NS-02',
      name: 'Trạm Cuối mạng P. Hải Thượng (Nghi Sơn)',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-NGHISON',
      zoneCode: 'VP-NGHISON',
      areaCode: 'TH-NS',
      lat: 19.376,
      lng: 105.788,
      status: StationStatus.ONLINE,
      scenario: 'CHLORINE_BREACH_ACTIVE',
      deviceSerial: 'IOT-TH-2025-008',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: true,
      uptime: 96.8,
      calExpDays: 52,
    },
    {
      code: 'TRAM-HH-01',
      name: 'Trạm NMN Hoằng Hóa — Bể chứa sạch',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-HOANGHOA',
      zoneCode: 'VP-HOANGHOA',
      areaCode: 'TH-HH',
      lat: 19.8615,
      lng: 105.864,
      status: StationStatus.ONLINE,
      scenario: 'MICROBIO_PLANT',
      deviceSerial: 'IOT-TH-2025-009',
      deviceModel: 'Swan AMI Trides',
      isLegalDevice: true,
      uptime: 97.6,
      calExpDays: 105,
    },
    {
      code: 'TRAM-HH-02',
      name: 'Trạm Mạng lưới Xã Hoằng Tiến',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-HOANGHOA',
      zoneCode: 'VP-HOANGHOA',
      areaCode: 'TH-HH',
      lat: 19.874,
      lng: 105.915,
      status: StationStatus.SIGNAL_LOSS,
      scenario: 'SIGNAL_LOSS',
      deviceSerial: 'IOT-TH-2025-010',
      deviceModel: 'YSI IQ SensorNet 2020',
      isLegalDevice: true,
      uptime: 88.4,
      calExpDays: 45,
      signalLossReason: 'Mất kết nối trạm phát sóng 4G/NB-IoT khu vực ven biển',
    },
    {
      code: 'TRAM-QX-01',
      name: 'Trạm Đầu nguồn NMN Quảng Xương',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-QUANGXUONG',
      zoneCode: 'VP-QUANGXUONG',
      areaCode: 'TH-QX',
      lat: 19.6805,
      lng: 105.7955,
      status: StationStatus.ONLINE,
      scenario: 'TURBIDITY_WARNING',
      deviceSerial: 'IOT-TH-2025-011',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: true,
      uptime: 95.3,
      calExpDays: -5, // Expired legal device => K6 Red!
    },
    {
      code: 'TRAM-QX-02',
      name: 'Trạm Mạng lưới Xã Quảng Thái',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-QUANGXUONG',
      zoneCode: 'VP-QUANGXUONG',
      areaCode: 'TH-QX',
      lat: 19.648,
      lng: 105.828,
      status: StationStatus.MAINTENANCE,
      scenario: 'QAQC_ISSUES',
      deviceSerial: 'IOT-TH-2025-012',
      deviceModel: 'YSI IQ SensorNet 2020',
      isLegalDevice: false,
      uptime: 91.5,
      calExpDays: 12, // <= 30 days
      signalLossReason: 'Đang bảo trì vệ sinh đầu đo độ đục định kỳ',
    },
    {
      code: 'TRAM-TX-01',
      name: 'Trạm TT. Thọ Xuân — Cửa ra NMN',
      type: StationType.INDEPENDENT_IOT,
      plantCode: 'NMN-THOXUAN',
      zoneCode: 'VP-THOXUAN',
      areaCode: 'TH-TX',
      lat: 19.934,
      lng: 105.498,
      status: StationStatus.ONLINE,
      scenario: 'HEALTHY',
      deviceSerial: 'IOT-TH-2025-013',
      deviceModel: 'Endress+Hauser Liquiline CM444',
      isLegalDevice: true,
      uptime: 98.7,
      calExpDays: 125,
    },
    {
      code: 'TRAM-TX-02',
      name: 'Điểm đo mở rộng Khu Lam Sơn (Chưa truyền dữ liệu)',
      type: StationType.SAMPLING_POINT,
      plantCode: 'NMN-THOXUAN',
      zoneCode: 'VP-THOXUAN',
      areaCode: 'TH-TX',
      lat: 19.908,
      lng: 105.435,
      status: StationStatus.NO_DATA,
      scenario: 'NO_DATA',
      deviceSerial: 'IOT-TH-2025-014',
      deviceModel: 'Hach SC4500 Multi-Probe',
      isLegalDevice: false,
      uptime: 0,
      calExpDays: 180,
      signalLossReason: 'Trạm mới lắp đặt, chưa hoàn tất đấu nối nguồn truyền dữ liệu',
    },
  ];

  const stationMap: Record<string, string> = {};
  const deviceMap: Record<string, string> = {};

  for (const s of stationSpecs) {
    const lastMeas =
      s.scenario === 'NO_DATA'
        ? null
        : s.scenario === 'SIGNAL_LOSS'
          ? minsAgo(95)
          : minsAgo(3);
    const lastRecv =
      s.scenario === 'NO_DATA'
        ? null
        : s.scenario === 'SIGNAL_LOSS'
          ? minsAgo(94)
          : minsAgo(2);

    const st = await prisma.station.create({
      data: {
        code: s.code,
        name: s.name,
        type: s.type,
        plantId: plantMap[s.plantCode],
        serviceZoneId: zoneMap[s.zoneCode],
        areaId: areaMap[s.areaCode],
        lat: s.lat,
        lng: s.lng,
        status: s.status,
        lastMeasuredAt: lastMeas,
        lastReceivedAt: lastRecv,
      },
    });
    stationMap[s.code] = st.id;

    const devStatus =
      s.status === StationStatus.SIGNAL_LOSS
        ? DeviceStatus.SIGNAL_LOSS
        : s.status === StationStatus.MAINTENANCE
          ? DeviceStatus.MAINTENANCE
          : DeviceStatus.ACTIVE;

    const dev = await prisma.device.create({
      data: {
        serialNumber: s.deviceSerial,
        name: `Cảm biến đa chỉ tiêu — ${s.code}`,
        model: s.deviceModel,
        stationId: st.id,
        isLegalDevice: s.isLegalDevice,
        status: devStatus,
        uptimePercent30d: s.uptime,
        lastHeartbeatAt: lastRecv,
        lastSignalLossReason: s.signalLossReason ?? null,
        calibrationDate: daysAgo(365 - s.calExpDays),
        calibrationExpiresAt: daysFromNow(s.calExpDays),
      },
    });
    deviceMap[s.code] = dev.id;
  }

  // 7. Time-series Measurements (30 days history + dense recent 4h for IoT params)
  console.log('Generating 30-day IoT & SCADA measurement time-series...');
  const measurementsBatch: Array<{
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

  // Build timestamps:
  // Days -30 to -3: every 6h (108 points)
  // Days -3 to -0.16 (4h ago): every 1h (68 points)
  // Last 4h: every 5 minutes (48 points)
  const timestamps: Date[] = [];
  for (let h = 30 * 24; h > 72; h -= 6) timestamps.push(hoursAgo(h));
  for (let h = 72; h > 4; h -= 1) timestamps.push(hoursAgo(h));
  for (let m = 240; m >= 5; m -= 5) timestamps.push(minsAgo(m));

  const iotParams: Array<{ code: ParameterCode; unit: string; threshold: string }> = [
    { code: ParameterCode.PH, unit: '–', threshold: '6,0–8,5' },
    { code: ParameterCode.TURBIDITY, unit: 'NTU', threshold: '≤ 2 NTU' },
    { code: ParameterCode.FREE_CHLORINE, unit: 'mg/L', threshold: '0,2–1,0 mg/L' },
  ];

  for (const s of stationSpecs) {
    if (s.scenario === 'NO_DATA') continue;

    const stId = stationMap[s.code];
    const devId = deviceMap[s.code];

    for (let idx = 0; idx < timestamps.length; idx++) {
      const ts = timestamps[idx];
      const ageMins = (now.getTime() - ts.getTime()) / 60000;

      // SIGNAL_LOSS station stops sending 95 mins ago
      if (s.scenario === 'SIGNAL_LOSS' && ageMins < 95) continue;

      for (const p of iotParams) {
        let value = 0;
        let qaqc: QaqcStatus = QaqcStatus.VALID;

        if (p.code === ParameterCode.PH) {
          value = 7.1 + (rand() - 0.5) * 0.6;
        } else if (p.code === ParameterCode.TURBIDITY) {
          value = 0.45 + rand() * 0.55;
        } else {
          value = 0.48 + (rand() - 0.5) * 0.24;
        }

        // Scenario-specific anomalies
        if (s.scenario === 'CHLORINE_BREACH_ACTIVE') {
          if (p.code === ParameterCode.FREE_CHLORINE && ageMins <= 360) {
            // Active continuous breach (< 0.2 mg/L) over the last 6 hours
            value = 0.11 + rand() * 0.05;
          } else if (p.code === ParameterCode.TURBIDITY && ageMins > 1440 && ageMins < 2880 && rand() < 0.2) {
            value = 2.25 + rand() * 0.4;
          }
        } else if (s.scenario === 'TURBIDITY_WARNING') {
          // Had turbidity breach 12-18h ago, now stable in threshold for >8 hours (eligible for verification & closing!)
          if (p.code === ParameterCode.TURBIDITY && ageMins >= 480 && ageMins <= 1080) {
            value = 2.45 + rand() * 0.55;
          }
        } else if (s.scenario === 'MICROBIO_PLANT') {
          if (p.code === ParameterCode.FREE_CHLORINE && ageMins >= 300 && ageMins <= 1200) {
            value = 0.15 + rand() * 0.04;
          }
        } else if (s.scenario === 'QAQC_ISSUES') {
          if (s.status === StationStatus.MAINTENANCE && ageMins <= 180) {
            qaqc = QaqcStatus.MAINTENANCE;
            value = p.code === ParameterCode.TURBIDITY ? 6.8 : value;
          } else if (p.code === ParameterCode.PH && idx % 45 === 10) {
            // Out of physical range error => excluded from WQCI!
            qaqc = QaqcStatus.OUT_OF_RANGE;
            value = 15.8;
          } else if (p.code === ParameterCode.TURBIDITY && idx >= timestamps.length - 30 && idx <= timestamps.length - 10) {
            // Flatline > 2h => excluded from WQCI!
            qaqc = QaqcStatus.FLATLINE;
            value = 0.88;
          }
        } else if (s.scenario === 'K8_DISCREPANCY') {
          if (p.code === ParameterCode.TURBIDITY && rand() < 0.045) {
            value = 2.15 + rand() * 0.25;
          }
        } else if (s.scenario === 'HEALTHY') {
          // Occasional tiny 0.5% compliant edge noise, stays >= 99% WQCI
          if (p.code === ParameterCode.TURBIDITY && idx === 40) {
            value = 2.08;
          }
        }

        value = Number(value.toFixed(2));
        const isCompliant = evaluateCompliance({ parameterCode: p.code, value });

        measurementsBatch.push({
          stationId: stId,
          deviceId: devId,
          parameterCode: p.code,
          source: MeasurementSource.INDEPENDENT_IOT,
          rawValue: value,
          unit: p.unit,
          measuredAt: ts,
          receivedAt: new Date(ts.getTime() + 25 * 1000), // 25s latency (<= 5 min SLA)
          qaqcStatus: qaqc,
          isCompliant,
          appliedThresholdText: p.threshold,
        });

        // Also seed paired UTILITY_SCADA self-reported readings for recent 48h on selected stations for K8 comparison!
        if (
          ageMins <= 48 * 60 &&
          idx % 4 === 0 &&
          ['TRAM-MS-01', 'TRAM-SS-01', 'TRAM-BS-01', 'TRAM-NS-01', 'TRAM-NS-02', 'TRAM-QX-01'].includes(s.code)
        ) {
          let scadaVal = value + (rand() - 0.5) * 0.04;
          // Inject K8 discrepancy (> 2x error margin) on Bim Son & Nghi Son!
          if (s.code === 'TRAM-BS-01' && p.code === ParameterCode.TURBIDITY) {
            scadaVal = Math.max(0.1, value - 0.52); // margin=0.15 => 2x=0.30, diff=0.52 WARNING!
          }
          if (s.code === 'TRAM-NS-02' && p.code === ParameterCode.FREE_CHLORINE && ageMins <= 360) {
            scadaVal = 0.42; // Independent reads ~0.13 while utility self-report claims 0.42 => diff 0.29 > 0.10 WARNING!
          }
          if (s.code === 'TRAM-NS-01' && p.code === ParameterCode.PH) {
            scadaVal = value + 0.28; // margin=0.10 => 2x=0.20, diff=0.28 WARNING!
          }
          scadaVal = Number(scadaVal.toFixed(2));
          measurementsBatch.push({
            stationId: stId,
            deviceId: null,
            parameterCode: p.code,
            source: MeasurementSource.UTILITY_SCADA,
            rawValue: scadaVal,
            unit: p.unit,
            measuredAt: ts,
            receivedAt: new Date(ts.getTime() + 90 * 1000),
            qaqcStatus: QaqcStatus.VALID,
            isCompliant: evaluateCompliance({ parameterCode: p.code, value: scadaVal }),
            appliedThresholdText: p.threshold,
          });
        }
      }
    }
  }

  // Insert in chunks of 2000 for speed
  for (let i = 0; i < measurementsBatch.length; i += 2000) {
    await prisma.measurement.createMany({
      data: measurementsBatch.slice(i, i + 2000),
    });
  }
  console.log(`Inserted ${measurementsBatch.length} measurements.`);

  // Add a manual flag log example to prove immutable rawValue + flag history
  const sampleFlagged = await prisma.measurement.findFirst({
    where: { stationId: stationMap['TRAM-BS-02'], qaqcStatus: QaqcStatus.FLATLINE },
    orderBy: { measuredAt: 'desc' },
  });
  if (sampleFlagged) {
    await prisma.measurement.update({
      where: { id: sampleFlagged.id },
      data: { qaqcStatus: QaqcStatus.MANUAL_FLAGGED },
    });
    await prisma.measurementFlagLog.create({
      data: {
        measurementId: sampleFlagged.id,
        previousStatus: QaqcStatus.FLATLINE,
        newStatus: QaqcStatus.MANUAL_FLAGGED,
        reason: 'Xác nhận kẹt bọt khí tại đầu đo độ đục trong phiên kiểm tra hiện trường',
        flaggedById: userByRole[UserRole.OPERATOR],
      },
    });
  }

  // 8. Maintenance Tickets (M4)
  await prisma.maintenanceTicket.createMany({
    data: [
      {
        code: 'BT-2026-001',
        deviceId: deviceMap['TRAM-HH-02'],
        stationId: stationMap['TRAM-HH-02'],
        type: MaintenanceType.SIGNAL_LOSS,
        status: MaintenanceStatus.IN_PROGRESS,
        title: 'Khắc phục mất tín hiệu 4G/NB-IoT trạm Xã Hoằng Tiến',
        description: 'Trạm ngừng truyền dữ liệu >90 phút. Đã cử kỹ thuật viên kiểm tra bộ phát và nguồn dự phòng.',
        downtimeReason: 'Mất kết nối trạm phát sóng 4G/NB-IoT khu vực ven biển',
        assignedToId: userByRole[UserRole.OPERATOR],
        createdById: userByRole[UserRole.OPERATOR],
        createdAt: minsAgo(65),
      },
      {
        code: 'BT-2026-002',
        deviceId: deviceMap['TRAM-QX-01'],
        stationId: stationMap['TRAM-QX-01'],
        type: MaintenanceType.CALIBRATION,
        status: MaintenanceStatus.OPEN,
        title: 'Kiểm định/hiệu chuẩn lại thiết bị đo pháp lý NMN Quảng Xương',
        description: 'Thiết bị đo pháp lý đã quá hạn kiểm định 5 ngày, cần phối hợp Trung tâm Kỹ thuật TCĐLCL thực hiện khẩn.',
        downtimeReason: 'Quá hạn kiểm định pháp lý',
        assignedToId: userByRole[UserRole.OPERATOR],
        createdById: userByRole[UserRole.WATER_AUTHORITY],
        createdAt: daysAgo(4),
      },
      {
        code: 'BT-2026-003',
        deviceId: deviceMap['TRAM-QX-02'],
        stationId: stationMap['TRAM-QX-02'],
        type: MaintenanceType.ROUTINE,
        status: MaintenanceStatus.IN_PROGRESS,
        title: 'Vệ sinh và bảo trì đầu đo quang học Trạm Quảng Thái',
        description: 'Bảo trì định kỳ hàng quý và thay dung dịch chuẩn clo dư.',
        downtimeReason: 'Bảo trì định kỳ theo kế hoạch',
        assignedToId: userByRole[UserRole.OPERATOR],
        createdById: userByRole[UserRole.OPERATOR],
        createdAt: hoursAgo(3),
      },
      {
        code: 'BT-2026-004',
        deviceId: deviceMap['TRAM-BS-01'],
        stationId: stationMap['TRAM-BS-01'],
        type: MaintenanceType.CALIBRATION,
        status: MaintenanceStatus.OPEN,
        title: 'Lên lịch hiệu chuẩn trước hạn 30 ngày — Trạm TX. Bỉm Sơn',
        description: 'Còn 18 ngày đến hạn hiệu chuẩn cảm biến đa chỉ tiêu.',
        assignedToId: userByRole[UserRole.OPERATOR],
        createdById: userByRole[UserRole.OPERATOR],
        createdAt: daysAgo(2),
      },
      {
        code: 'BT-2026-005',
        deviceId: deviceMap['TRAM-MS-01'],
        stationId: stationMap['TRAM-MS-01'],
        type: MaintenanceType.ROUTINE,
        status: MaintenanceStatus.RESOLVED,
        title: 'Kiểm tra sai số đầu đo pH và Clo dư NMN Mật Sơn',
        description: 'So sánh với mẫu chuẩn phòng lab, sai số trong giới hạn cho phép.',
        assignedToId: userByRole[UserRole.OPERATOR],
        createdById: userByRole[UserRole.OPERATOR],
        createdAt: daysAgo(12),
        resolvedAt: daysAgo(11),
      },
    ],
  });

  // 9. Lab Samples (Internal & External across Group A)
  const labSampleInputs: Array<{
    sampleCode: string;
    stationCode: string;
    plantCode: string;
    utilityCode: string;
    sampleType: LabSampleType;
    sampledAt: Date;
    labUnit: string;
    enteredRole: UserRole;
    inputChannel: InputChannel;
    note: string;
    values: Record<string, { value?: number; textValue?: string }>;
  }> = [
    {
      sampleCode: 'LAB-NK-2026-101',
      stationCode: 'TRAM-MS-01',
      plantCode: 'NMN-MATSON',
      utilityCode: 'UTL-THWACO',
      sampleType: LabSampleType.EXTERNAL_INSPECTION,
      sampledAt: daysAgo(3),
      labUnit: 'Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.MANUAL,
      note: 'Ngoại kiểm định kỳ tháng 12/2026 — tất cả 10 chỉ tiêu nhóm A đạt chuẩn.',
      values: {
        PH: { value: 7.25 },
        TURBIDITY: { value: 0.42 },
        FREE_CHLORINE: { value: 0.55 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 4 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.001 },
        PERMANGANATE: { value: 0.85 },
        AMMONIUM: { value: 0.12 },
      },
    },
    {
      sampleCode: 'LAB-NK-2026-102',
      stationCode: 'TRAM-HH-01',
      plantCode: 'NMN-HOANGHOA',
      utilityCode: 'UTL-HOANGHOA',
      sampleType: LabSampleType.EXTERNAL_INSPECTION,
      sampledAt: hoursAgo(9),
      labUnit: 'Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.MANUAL,
      note: 'Phát hiện vi sinh vượt ngưỡng tại mẫu ngoại kiểm bể chứa nước sạch NMN Hoằng Hóa.',
      values: {
        PH: { value: 7.1 },
        TURBIDITY: { value: 1.45 },
        FREE_CHLORINE: { value: 0.14 },
        TOTAL_COLIFORM: { value: 4 },
        ECOLI: { value: 2 },
        COLOR: { value: 8 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.003 },
        PERMANGANATE: { value: 1.35 },
        AMMONIUM: { value: 0.42 },
      },
    },
    {
      sampleCode: 'LAB-NK-2026-103',
      stationCode: 'TRAM-BS-01',
      plantCode: 'NMN-BIMSON',
      utilityCode: 'UTL-BIMSON',
      sampleType: LabSampleType.EXTERNAL_INSPECTION,
      sampledAt: daysAgo(2),
      labUnit: 'Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.EXCEL,
      note: 'Ngoại kiểm TX. Bỉm Sơn — đạt chuẩn, ghi nhận độ đục đo thực tế cao hơn số tự báo cáo.',
      values: {
        PH: { value: 7.4 },
        TURBIDITY: { value: 1.32 },
        FREE_CHLORINE: { value: 0.48 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 6 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.002 },
        PERMANGANATE: { value: 1.1 },
        AMMONIUM: { value: 0.25 },
      },
    },
    {
      sampleCode: 'LAB-NOI-2026-204',
      stationCode: 'TRAM-NS-01',
      plantCode: 'NMN-NGHISON',
      utilityCode: 'UTL-NGHISON',
      sampleType: LabSampleType.INTERNAL_CHECK,
      sampledAt: daysAgo(5),
      labUnit: 'Phòng Hóa nghiệm — Cấp nước KKT Nghi Sơn',
      enteredRole: UserRole.UTILITY,
      inputChannel: InputChannel.MANUAL,
      note: 'Nội kiểm định kỳ đầu tháng 12 tại đầu nguồn NMN Nghi Sơn.',
      values: {
        PH: { value: 7.3 },
        TURBIDITY: { value: 0.78 },
        FREE_CHLORINE: { value: 0.62 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 5 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.002 },
        PERMANGANATE: { value: 0.92 },
        AMMONIUM: { value: 0.18 },
      },
    },
    {
      sampleCode: 'LAB-NK-2026-105',
      stationCode: 'TRAM-QX-01',
      plantCode: 'NMN-QUANGXUONG',
      utilityCode: 'UTL-QUANGXUONG',
      sampleType: LabSampleType.EXTERNAL_INSPECTION,
      sampledAt: hoursAgo(2),
      labUnit: 'Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.MANUAL,
      note: 'Mẫu lấy xác minh sau xử lý sự cố độ đục tại NMN Quảng Xương — kết quả đạt chuẩn.',
      values: {
        PH: { value: 7.15 },
        TURBIDITY: { value: 0.85 },
        FREE_CHLORINE: { value: 0.52 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 7 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.004 },
        PERMANGANATE: { value: 1.2 },
        AMMONIUM: { value: 0.35 },
      },
    },
    {
      sampleCode: 'LAB-NK-2026-106',
      stationCode: 'TRAM-SS-01',
      plantCode: 'NMN-SAMSON',
      utilityCode: 'UTL-SAMSON',
      sampleType: LabSampleType.EXTERNAL_INSPECTION,
      sampledAt: daysAgo(6),
      labUnit: 'Trung tâm Kiểm soát Bệnh tật (CDC) Thanh Hóa',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.API,
      note: 'Ngoại kiểm định kỳ TP. Sầm Sơn — đạt chuẩn 10/10 chỉ tiêu nhóm A.',
      values: {
        PH: { value: 7.2 },
        TURBIDITY: { value: 0.51 },
        FREE_CHLORINE: { value: 0.58 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 4 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.001 },
        PERMANGANATE: { value: 0.78 },
        AMMONIUM: { value: 0.14 },
      },
    },
    {
      sampleCode: 'LAB-NK-2026-107',
      stationCode: 'TRAM-TX-01',
      plantCode: 'NMN-THOXUAN',
      utilityCode: 'UTL-THOXUAN',
      sampleType: LabSampleType.INTERNAL_CHECK,
      sampledAt: daysAgo(7),
      labUnit: 'Trung tâm Y tế huyện Thọ Xuân',
      enteredRole: UserRole.HEALTH_AUTHORITY,
      inputChannel: InputChannel.MANUAL,
      note: 'Nội kiểm nhóm A tháng 12/2026 — đạt chuẩn.',
      values: {
        PH: { value: 7.05 },
        TURBIDITY: { value: 0.68 },
        FREE_CHLORINE: { value: 0.45 },
        TOTAL_COLIFORM: { value: 0 },
        ECOLI: { value: 0 },
        COLOR: { value: 6 },
        ODOR: { textValue: 'Không có mùi lạ' },
        ARSENIC: { value: 0.002 },
        PERMANGANATE: { value: 0.95 },
        AMMONIUM: { value: 0.22 },
      },
    },
  ];

  const labSampleIds: Record<string, string> = {};
  for (const ls of labSampleInputs) {
    const resultRows = GROUP_A_PARAMETERS.map((def) => {
      const entry = ls.values[def.code];
      const isCompliant = evaluateCompliance({
        parameterCode: def.code,
        value: entry?.value ?? null,
        textValue: entry?.textValue ?? null,
      });
      return {
        parameterCode: def.code,
        value: entry?.value ?? null,
        textValue: entry?.textValue ?? null,
        unit: def.unit,
        isCompliant,
        appliedThresholdText: def.thresholdDisplay,
      };
    });
    const overallCompliant = resultRows.every((r) => r.isCompliant);

    const created = await prisma.labSample.create({
      data: {
        sampleCode: ls.sampleCode,
        stationId: stationMap[ls.stationCode],
        plantId: plantMap[ls.plantCode],
        utilityId: utilityMap[ls.utilityCode],
        sampleType: ls.sampleType,
        sampledAt: ls.sampledAt,
        receivedAt: new Date(ls.sampledAt.getTime() + 4 * 3600 * 1000),
        labUnit: ls.labUnit,
        enteredById: userByRole[ls.enteredRole],
        inputChannel: ls.inputChannel,
        overallCompliant,
        note: ls.note,
        results: { create: resultRows },
      },
    });
    labSampleIds[ls.sampleCode] = created.id;
  }

  // 10. Obligation Records (K7 — 4 obligation types per utility)
  const obligationSpecs: Array<{
    utilityCode: string;
    a: ObligationStatus;
    b: ObligationStatus;
    pub: ObligationStatus;
    qtr: ObligationStatus;
  }> = [
    { utilityCode: 'UTL-THWACO', a: 'COMPLIANT', b: 'COMPLIANT', pub: 'COMPLIANT', qtr: 'COMPLIANT' },
    { utilityCode: 'UTL-SAMSON', a: 'COMPLIANT', b: 'COMPLIANT', pub: 'COMPLIANT', qtr: 'COMPLIANT' },
    { utilityCode: 'UTL-BIMSON', a: 'COMPLIANT', b: 'COMPLIANT', pub: 'OVERDUE', qtr: 'COMPLIANT' },
    { utilityCode: 'UTL-NGHISON', a: 'COMPLIANT', b: 'OVERDUE', pub: 'OVERDUE', qtr: 'COMPLIANT' },
    { utilityCode: 'UTL-HOANGHOA', a: 'OVERDUE', b: 'OVERDUE', pub: 'OVERDUE', qtr: 'COMPLIANT' },
    { utilityCode: 'UTL-QUANGXUONG', a: 'COMPLIANT', b: 'COMPLIANT', pub: 'COMPLIANT', qtr: 'OVERDUE' },
    { utilityCode: 'UTL-THOXUAN', a: 'COMPLIANT', b: 'COMPLIANT', pub: 'COMPLIANT', qtr: 'COMPLIANT' },
  ];

  for (const ob of obligationSpecs) {
    const uid = utilityMap[ob.utilityCode];
    await prisma.obligationRecord.createMany({
      data: [
        {
          utilityId: uid,
          period: '2026-12',
          type: ObligationType.INTERNAL_GROUP_A,
          dueDate: daysFromNow(15),
          submittedAt: ob.a === 'COMPLIANT' ? daysAgo(4) : null,
          status: ob.a,
          note: 'Nội kiểm nhóm A tối thiểu 1 lần/tháng',
        },
        {
          utilityId: uid,
          period: '2026-H2',
          type: ObligationType.INTERNAL_GROUP_B,
          dueDate: daysAgo(2),
          submittedAt: ob.b === 'COMPLIANT' ? daysAgo(15) : null,
          status: ob.b,
          note: 'Nội kiểm nhóm B tối thiểu 1 lần/6 tháng',
        },
        {
          utilityId: uid,
          period: '2026-12',
          type: ObligationType.PUBLIC_DISCLOSURE,
          dueDate: daysAgo(1),
          submittedAt: ob.pub === 'COMPLIANT' ? daysAgo(2) : null,
          status: ob.pub,
          note: 'Công khai kết quả xét nghiệm trong ≤3 ngày làm việc',
        },
        {
          utilityId: uid,
          period: '2026-Q3',
          type: ObligationType.QUARTERLY_REPORT,
          dueDate: daysAgo(65),
          submittedAt: ob.qtr === 'COMPLIANT' ? daysAgo(68) : null,
          status: ob.qtr,
          note: 'Báo cáo quý gửi trong ≤5 ngày làm việc sau hết quý',
        },
      ],
    });
  }

  // 11. Incidents (covering all 5 workflow statuses, severities, escalations, microbio 24h SLA, follow-up 3m)
  const inc1 = await prisma.incident.create({
    data: {
      code: 'SC-2026-001',
      stationId: stationMap['TRAM-NS-02'],
      plantId: plantMap['NMN-NGHISON'],
      utilityId: utilityMap['UTL-NGHISON'],
      areaId: areaMap['TH-NS'],
      category: IncidentCategory.PHYSICO_CHEMICAL,
      severity: IncidentSeverity.RED,
      workflowStatus: IncidentWorkflowStatus.IN_PROGRESS,
      escalationLevel: EscalationLevel.ESCALATE_4H,
      parameterCode: ParameterCode.FREE_CHLORINE,
      triggerSource: 'IOT_15M',
      triggerSummary: 'Clo dư tự do tụt xuống 0,11–0,15 mg/L liên tục ≥15 phút tại Trạm cuối mạng P. Hải Thượng (ngưỡng 0,2–1,0 mg/L).',
      appliedThresholdText: '0,2–1,0 mg/L',
      slaDeadlineAt: hoursAgo(-18),
      assignedToRole: UserRole.UTILITY,
      assignedToUserId: userByRole[UserRole.UTILITY],
      explanation: 'Áp lực tuyến ống cuối mạng tăng cao vào giờ cao điểm KCN làm suy hao clo dư. Đang tăng châm clo bổ sung tại trạm tăng áp Hải Thượng.',
      correctiveAction: 'Điều chỉnh bơm định lượng clo trạm tăng áp từ 1,2 lên 1,6 L/h và xả cặn cuối tuyến.',
      createdAt: hoursAgo(6),
      events: {
        create: [
          {
            action: 'Tạo sự kiện tự động từ trạm IoT (vượt ngưỡng liên tục ≥15 phút)',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: hoursAgo(6),
          },
          {
            actorId: userByRole[UserRole.WATER_AUTHORITY],
            action: 'Giao việc xử lý cho Cấp nước KKT Nghi Sơn',
            fromStatus: IncidentWorkflowStatus.NEW,
            toStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
            note: 'Yêu cầu kiểm tra ngay tuyến ống cuối mạng và phản hồi trong 1 giờ.',
            createdAt: hoursAgo(5),
          },
          {
            actorId: userByRole[UserRole.UTILITY],
            action: 'Tiếp nhận và gửi giải trình phương án khắc phục',
            fromStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
            toStatus: IncidentWorkflowStatus.IN_PROGRESS,
            note: 'Đội kỹ thuật đã có mặt tại trạm tăng áp Hải Thượng để điều chỉnh châm clo.',
            createdAt: hoursAgo(3.5),
          },
        ],
      },
      notifications: {
        create: [
          {
            level: NotificationLevel.RED,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: UserRole.CUSTOMER,
            recipientName: 'Ông Nguyễn Văn Hùng',
            message: '[ĐỎ] SC-2026-001: Clo dư tự do dưới ngưỡng tại Trạm P. Hải Thượng (Nghi Sơn).',
            sentAt: new Date(hoursAgo(6).getTime() + 2 * 60000),
          },
          {
            level: NotificationLevel.RED,
            channel: NotificationChannel.SMS,
            recipientRole: UserRole.WATER_AUTHORITY,
            recipientName: 'Bà Trần Thị Lan',
            message: '[ĐỎ] SC-2026-001: Clo dư 0,12 mg/L liên tục >=15 phút tại NMN Nghi Sơn.',
            sentAt: new Date(hoursAgo(6).getTime() + 2 * 60000),
          },
          {
            level: NotificationLevel.RED,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: UserRole.UTILITY,
            recipientName: 'Ông Vũ Đức Thắng',
            message: '[ĐỎ] Yêu cầu xử lý sự cố SC-2026-001 (Clo dư thấp cuối mạng P. Hải Thượng).',
            sentAt: new Date(hoursAgo(6).getTime() + 3 * 60000),
          },
        ],
      },
    },
  });

  const inc2 = await prisma.incident.create({
    data: {
      code: 'SC-2026-002',
      stationId: stationMap['TRAM-HH-01'],
      plantId: plantMap['NMN-HOANGHOA'],
      utilityId: utilityMap['UTL-HOANGHOA'],
      areaId: areaMap['TH-HH'],
      category: IncidentCategory.MICROBIOLOGY,
      severity: IncidentSeverity.RED,
      workflowStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
      escalationLevel: EscalationLevel.ESCALATE_4H,
      parameterCode: ParameterCode.TOTAL_COLIFORM,
      triggerSource: 'LAB_SAMPLE',
      triggerRecordId: labSampleIds['LAB-NK-2026-102'],
      triggerSummary: 'Mẫu ngoại kiểm LAB-NK-2026-102 phát hiện Coliform tổng số 4 CFU/100 mL và E. coli 2 CFU/100 mL (ngưỡng < 1).',
      appliedThresholdText: '< 1 CFU/100 mL',
      slaDeadlineAt: hoursAgo(-15), // 24h SLA from 9h ago => 15h remaining
      assignedToRole: UserRole.HEALTH_AUTHORITY,
      assignedToUserId: userByRole[UserRole.HEALTH_AUTHORITY],
      explanation: 'Trung tâm Cấp nước Hoằng Hóa đã nhận thông báo từ CDC, đang tiến hành súc xả bể chứa nước sạch và kiểm tra khử trùng.',
      createdAt: hoursAgo(9),
      events: {
        create: [
          {
            actorId: userByRole[UserRole.HEALTH_AUTHORITY],
            action: 'Tạo sự cố vi sinh tự động từ kết quả ngoại kiểm LAB-NK-2026-102 (bắt đầu đồng hồ 24h)',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: hoursAgo(9),
          },
          {
            actorId: userByRole[UserRole.HEALTH_AUTHORITY],
            action: 'Thông báo khẩn và giao đơn vị cấp nước khắc phục, lấy lại 2 mẫu tại bể & tại vòi',
            fromStatus: IncidentWorkflowStatus.NEW,
            toStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
            note: 'Phối hợp CDC Thanh Hóa giám sát lấy mẫu tái kiểm trong vòng 24 giờ.',
            createdAt: hoursAgo(8),
          },
        ],
      },
      notifications: {
        create: [
          {
            level: NotificationLevel.RED,
            channel: NotificationChannel.SMS,
            recipientRole: UserRole.HEALTH_AUTHORITY,
            recipientName: 'BS. Lê Minh Tuấn',
            message: '[ĐỎ - VI SINH] SC-2026-002: Coliform/E. coli vượt ngưỡng tại NMN Hoằng Hóa. Bắt đầu đồng hồ 24h.',
            sentAt: new Date(hoursAgo(9).getTime() + 90 * 1000),
          },
          {
            level: NotificationLevel.RED,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: UserRole.CUSTOMER,
            recipientName: 'Ông Nguyễn Văn Hùng',
            message: '[ĐỎ - VI SINH] SC-2026-002 tại NMN Hoằng Hóa (Coliform 4, E. coli 2 CFU/100mL).',
            sentAt: new Date(hoursAgo(9).getTime() + 120 * 1000),
          },
        ],
      },
      followUps: {
        create: [
          {
            utilityId: utilityMap['UTL-HOANGHOA'],
            stationId: stationMap['TRAM-HH-01'],
            type: FollowUpType.MICROBIO_RESERVOIR,
            title: 'Lấy mẫu vi sinh xác minh lại tại bể chứa nước sạch NMN Hoằng Hóa',
            dueDate: hoursAgo(-15),
            status: FollowUpStatus.PENDING,
          },
          {
            utilityId: utilityMap['UTL-HOANGHOA'],
            stationId: stationMap['TRAM-HH-01'],
            type: FollowUpType.MICROBIO_TAP,
            title: 'Lấy mẫu vi sinh xác minh lại tại vòi hộ sử dụng (vùng phục vụ Hoằng Hóa)',
            dueDate: hoursAgo(-15),
            status: FollowUpStatus.PENDING,
          },
        ],
      },
    },
  });

  // Yellow alert: signal loss > 30 mins
  await prisma.incident.create({
    data: {
      code: 'SC-2026-003',
      stationId: stationMap['TRAM-HH-02'],
      plantId: plantMap['NMN-HOANGHOA'],
      utilityId: utilityMap['UTL-HOANGHOA'],
      areaId: areaMap['TH-HH'],
      category: IncidentCategory.SIGNAL_LOSS,
      severity: IncidentSeverity.YELLOW,
      workflowStatus: IncidentWorkflowStatus.NEW,
      escalationLevel: EscalationLevel.REMIND_1H,
      triggerSource: 'DEVICE_MONITOR',
      triggerSummary: 'Trạm Mạng lưới Xã Hoằng Tiến mất tín hiệu truyền dữ liệu 95 phút (>30 phút).',
      assignedToRole: UserRole.OPERATOR,
      assignedToUserId: userByRole[UserRole.OPERATOR],
      createdAt: minsAgo(65),
      events: {
        create: [
          {
            action: 'Phát hiện mất tín hiệu >30 phút — tạo cảnh báo Vàng và gửi Đơn vị vận hành',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: minsAgo(65),
          },
        ],
      },
      notifications: {
        create: [
          {
            level: NotificationLevel.YELLOW,
            channel: NotificationChannel.EMAIL,
            recipientRole: UserRole.OPERATOR,
            recipientName: 'KS. Phạm Quốc Bảo',
            message: '[VÀNG] Trạm TRAM-HH-02 mất tín hiệu >30 phút.',
            sentAt: minsAgo(60),
          },
        ],
      },
    },
  });

  // Pending verification incident (stable >6h + passing lab sample => ready to close in demo!)
  await prisma.incident.create({
    data: {
      code: 'SC-2026-004',
      stationId: stationMap['TRAM-QX-01'],
      plantId: plantMap['NMN-QUANGXUONG'],
      utilityId: utilityMap['UTL-QUANGXUONG'],
      areaId: areaMap['TH-QX'],
      category: IncidentCategory.PHYSICO_CHEMICAL,
      severity: IncidentSeverity.RED,
      workflowStatus: IncidentWorkflowStatus.PENDING_VERIFICATION,
      escalationLevel: EscalationLevel.NONE,
      parameterCode: ParameterCode.TURBIDITY,
      triggerSource: 'IOT_15M',
      triggerSummary: 'Độ đục sau lọc tăng lên 2,5–2,9 NTU liên tục 45 phút tại NMN Quảng Xương (ngưỡng ≤ 2 NTU).',
      appliedThresholdText: '≤ 2 NTU',
      assignedToRole: UserRole.WATER_AUTHORITY,
      assignedToUserId: userByRole[UserRole.WATER_AUTHORITY],
      explanation: 'Nước thô sông Lý đục tăng đột biến sau mưa lớn đêm qua, quá tải bể lắng tạm thời.',
      correctiveAction: 'Đã tăng liều lượng phèn PAC, rửa ngược toàn bộ bể lọc nhanh. Độ đục đo online đã ổn định < 1,0 NTU liên tục hơn 8 giờ và mẫu CDC LAB-NK-2026-105 đạt chuẩn.',
      verificationEvidence: 'Biên bản rửa lọc số 12/BB-QX + Phiếu kết quả ngoại kiểm LAB-NK-2026-105 (Độ đục 0,85 NTU).',
      createdAt: hoursAgo(18),
      events: {
        create: [
          {
            action: 'Tạo sự cố tự động từ trạm IoT TRAM-QX-01',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: hoursAgo(18),
          },
          {
            actorId: userByRole[UserRole.WATER_AUTHORITY],
            action: 'Giao việc xử lý khẩn cho Cấp nước Quảng Xương',
            fromStatus: IncidentWorkflowStatus.NEW,
            toStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
            createdAt: hoursAgo(17.5),
          },
          {
            action: 'Đơn vị cấp nước cập nhật xử lý rửa ngược bể lọc và tối ưu keo tụ PAC',
            fromStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
            toStatus: IncidentWorkflowStatus.IN_PROGRESS,
            createdAt: hoursAgo(14),
          },
          {
            actorId: userByRole[UserRole.HEALTH_AUTHORITY],
            action: 'Đính kèm mẫu xác minh LAB-NK-2026-105 đạt chuẩn, chuyển chờ Sở Xây dựng xác minh đóng sự cố',
            fromStatus: IncidentWorkflowStatus.IN_PROGRESS,
            toStatus: IncidentWorkflowStatus.PENDING_VERIFICATION,
            createdAt: hoursAgo(1.5),
          },
        ],
      },
    },
  });

  // Closed physico-chemical incident (demonstrates MTTR + auto 3-month follow-up sampling!)
  await prisma.incident.create({
    data: {
      code: 'SC-2026-005',
      stationId: stationMap['TRAM-BS-01'],
      plantId: plantMap['NMN-BIMSON'],
      utilityId: utilityMap['UTL-BIMSON'],
      areaId: areaMap['TH-BS'],
      category: IncidentCategory.PHYSICO_CHEMICAL,
      severity: IncidentSeverity.RED,
      workflowStatus: IncidentWorkflowStatus.CLOSED,
      escalationLevel: EscalationLevel.NONE,
      parameterCode: ParameterCode.TURBIDITY,
      triggerSource: 'IOT_15M',
      triggerSummary: 'Độ đục vượt ngưỡng 2,35 NTU kéo dài 30 phút tại TX. Bỉm Sơn.',
      appliedThresholdText: '≤ 2 NTU',
      explanation: 'Xáo trộn đường ống truyền tải sau sự cố mất điện trạm bơm cấp II.',
      correctiveAction: 'Đã xả kiệt tuyến ống chính và ổn định bơm cấp II; độ đục ổn định 0,72 NTU liên tục 12 giờ.',
      verificationEvidence: 'Dữ liệu IoT ổn định 12h + Biên bản nghiệm thu số 08/BB-BS.',
      closeBasis: 'Dữ liệu online ổn định trong ngưỡng ≥ 6 giờ (12 giờ liên tục) và mẫu kiểm tra đạt chuẩn.',
      closedById: userByRole[UserRole.WATER_AUTHORITY],
      closedAt: daysAgo(10),
      createdAt: new Date(daysAgo(10).getTime() - 11 * 3600 * 1000), // MTTR = 11 hours
      events: {
        create: [
          {
            action: 'Tạo sự cố tự động từ trạm IoT TRAM-BS-01',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: new Date(daysAgo(10).getTime() - 11 * 3600 * 1000),
          },
          {
            actorId: userByRole[UserRole.WATER_AUTHORITY],
            action: 'Xác minh đạt điều kiện và đóng sự cố — tự động sinh lịch lấy mẫu hậu kiểm 3 tháng',
            fromStatus: IncidentWorkflowStatus.PENDING_VERIFICATION,
            toStatus: IncidentWorkflowStatus.CLOSED,
            note: 'Dữ liệu online ổn định ≥ 6h.',
            createdAt: daysAgo(10),
          },
        ],
      },
      notifications: {
        create: [
          {
            level: NotificationLevel.CLOSED,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: UserRole.CUSTOMER,
            recipientName: 'Các bên liên quan',
            message: '[ĐÃ ĐÓNG] Sự cố SC-2026-005 tại TX. Bỉm Sơn đã được xác minh khắc phục và đóng.',
            sentAt: daysAgo(10),
          },
        ],
      },
      followUps: {
        create: [
          {
            utilityId: utilityMap['UTL-BIMSON'],
            stationId: stationMap['TRAM-BS-01'],
            type: FollowUpType.PHYSICO_MONTHLY_3M,
            title: 'Lấy mẫu hậu kiểm hóa lý tháng 1/3 (sau sự cố SC-2026-005)',
            dueDate: daysFromNow(20),
            status: FollowUpStatus.PENDING,
          },
          {
            utilityId: utilityMap['UTL-BIMSON'],
            stationId: stationMap['TRAM-BS-01'],
            type: FollowUpType.PHYSICO_MONTHLY_3M,
            title: 'Lấy mẫu hậu kiểm hóa lý tháng 2/3 (sau sự cố SC-2026-005)',
            dueDate: daysFromNow(50),
            status: FollowUpStatus.PENDING,
          },
          {
            utilityId: utilityMap['UTL-BIMSON'],
            stationId: stationMap['TRAM-BS-01'],
            type: FollowUpType.PHYSICO_MONTHLY_3M,
            title: 'Lấy mẫu hậu kiểm hóa lý tháng 3/3 (sau sự cố SC-2026-005)',
            dueDate: daysFromNow(80),
            status: FollowUpStatus.PENDING,
          },
        ],
      },
    },
  });

  // Yellow alert: K8 data discrepancy
  await prisma.incident.create({
    data: {
      code: 'SC-2026-006',
      stationId: stationMap['TRAM-BS-01'],
      plantId: plantMap['NMN-BIMSON'],
      utilityId: utilityMap['UTL-BIMSON'],
      areaId: areaMap['TH-BS'],
      category: IncidentCategory.DATA_DISCREPANCY,
      severity: IncidentSeverity.YELLOW,
      workflowStatus: IncidentWorkflowStatus.ACKNOWLEDGED,
      escalationLevel: EscalationLevel.NONE,
      parameterCode: ParameterCode.TURBIDITY,
      triggerSource: 'K8_CHECK',
      triggerSummary: 'Độ lệch độ đục giữa SCADA tự báo cáo và Trạm IoT độc lập TX. Bỉm Sơn đạt 0,52 NTU (> 2 × sai số thiết bị 0,30 NTU).',
      appliedThresholdText: 'Độ lệch ≤ 0,30 NTU (2× sai số)',
      assignedToRole: UserRole.OPERATOR,
      assignedToUserId: userByRole[UserRole.OPERATOR],
      createdAt: hoursAgo(14),
      events: {
        create: [
          {
            action: 'Cảnh báo độ lệch dữ liệu K8 vượt > 2 lần sai số thiết bị',
            toStatus: IncidentWorkflowStatus.NEW,
            createdAt: hoursAgo(14),
          },
        ],
      },
    },
  });

  // 12. Citizen Complaints (K9 — Hotline, Zalo OA, 1022)
  await prisma.citizenComplaint.createMany({
    data: [
      {
        code: 'PA-2026-001',
        channel: ComplaintChannel.ZALO_OA,
        areaId: areaMap['TH-NS'],
        utilityId: utilityMap['UTL-NGHISON'],
        reporterName: 'Nguyễn Thị Hoa',
        reporterPhone: '0912 456 789',
        address: 'Tổ dân phố Bắc Hải, P. Hải Thượng, TX. Nghi Sơn',
        content: 'Nước sinh hoạt chiều nay có mùi hơi tanh, nghi thiếu clo khử trùng.',
        status: ComplaintStatus.IN_PROGRESS,
        linkedIncidentId: inc1.id,
        handledById: userByRole[UserRole.WATER_AUTHORITY],
        createdAt: hoursAgo(4),
      },
      {
        code: 'PA-2026-002',
        channel: ComplaintChannel.PORTAL_1022,
        areaId: areaMap['TH-HH'],
        utilityId: utilityMap['UTL-HOANGHOA'],
        reporterName: 'Lê Văn Dũng',
        reporterPhone: '0983 221 044',
        address: 'Thôn 3, xã Hoằng Đức, Huyện Hoằng Hóa',
        content: 'Đề nghị kiểm tra chất lượng nước máy khu vực xã Hoằng Đức, hộ dân lo ngại sau thông báo súc xả bể.',
        status: ComplaintStatus.NEW,
        linkedIncidentId: inc2.id,
        createdAt: hoursAgo(3),
      },
      {
        code: 'PA-2026-003',
        channel: ComplaintChannel.HOTLINE,
        areaId: areaMap['TH-QX'],
        utilityId: utilityMap['UTL-QUANGXUONG'],
        reporterName: 'Phạm Minh Hải',
        reporterPhone: '0977 889 312',
        address: 'Khu phố 2, TT. Tân Phong, Huyện Quảng Xương',
        content: 'Sáng sớm nước có màu hơi đục nhẹ khoảng 30 phút sau đó trong trở lại.',
        status: ComplaintStatus.IN_PROGRESS,
        handledById: userByRole[UserRole.WATER_AUTHORITY],
        createdAt: hoursAgo(11),
      },
      {
        code: 'PA-2026-004',
        channel: ComplaintChannel.HOTLINE,
        areaId: areaMap['TH-TP'],
        utilityId: utilityMap['UTL-THWACO'],
        reporterName: 'Trịnh Quang Minh',
        reporterPhone: '0904 112 567',
        address: 'Đường Lê Hoàn, P. Lam Sơn, TP. Thanh Hóa',
        content: 'Áp lực nước yếu vào khung giờ 18h-19h, chất lượng nước trong bình thường.',
        status: ComplaintStatus.RESOLVED,
        handledById: userByRole[UserRole.WATER_AUTHORITY],
        resolutionNote: 'Đơn vị cấp nước đã cân chỉnh van phân khu, áp lực ổn định trở lại.',
        createdAt: daysAgo(4),
        resolvedAt: daysAgo(3),
      },
      {
        code: 'PA-2026-005',
        channel: ComplaintChannel.ZALO_OA,
        areaId: areaMap['TH-BS'],
        utilityId: utilityMap['UTL-BIMSON'],
        reporterName: 'Đỗ Văn Cường',
        reporterPhone: '0915 774 221',
        address: 'P. Ngọc Trạo, TX. Bỉm Sơn',
        content: 'Phản ánh cặn lắng nhẹ sau lần mất điện tuần trước.',
        status: ComplaintStatus.RESOLVED,
        handledById: userByRole[UserRole.WATER_AUTHORITY],
        resolutionNote: 'Đã xả cặn cuối tuyến và xác minh độ đục đạt chuẩn < 1 NTU.',
        createdAt: daysAgo(9),
        resolvedAt: daysAgo(8),
      },
    ],
  });

  // 13. Initial Audit Logs
  await prisma.auditLog.createMany({
    data: [
      {
        userId: userByRole[UserRole.WATER_AUTHORITY],
        userRole: UserRole.WATER_AUTHORITY,
        userName: 'Bà Trần Thị Lan',
        action: 'CLOSE_INCIDENT',
        entityType: 'Incident',
        entityId: 'SC-2026-005',
        beforeJson: { workflowStatus: 'PENDING_VERIFICATION' },
        afterJson: { workflowStatus: 'CLOSED', followUpSchedulesCreated: 3 },
        reason: 'Dữ liệu online ổn định 12h liên tục ≥6h và mẫu kiểm tra đạt chuẩn.',
        createdAt: daysAgo(10),
      },
      {
        userId: userByRole[UserRole.HEALTH_AUTHORITY],
        userRole: UserRole.HEALTH_AUTHORITY,
        userName: 'BS. Lê Minh Tuấn',
        action: 'CREATE_LAB_SAMPLE',
        entityType: 'LabSample',
        entityId: 'LAB-NK-2026-102',
        afterJson: { overallCompliant: false, incidentCreated: 'SC-2026-002' },
        reason: 'Nhập kết quả ngoại kiểm CDC phát hiện vi sinh vượt ngưỡng tại NMN Hoằng Hóa.',
        createdAt: hoursAgo(9),
      },
      {
        userId: userByRole[UserRole.OPERATOR],
        userRole: UserRole.OPERATOR,
        userName: 'KS. Phạm Quốc Bảo',
        action: 'FLAG_MEASUREMENT',
        entityType: 'Measurement',
        entityId: sampleFlagged?.id ?? 'N/A',
        beforeJson: { qaqcStatus: 'FLATLINE' },
        afterJson: { qaqcStatus: 'MANUAL_FLAGGED' },
        reason: 'Xác nhận kẹt bọt khí tại đầu đo độ đục trong phiên kiểm tra hiện trường',
        createdAt: hoursAgo(5),
      },
    ],
  });

  console.log('Seed completed successfully!');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
