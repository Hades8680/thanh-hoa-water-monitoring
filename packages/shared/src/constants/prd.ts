export enum UserRole {
  CUSTOMER = 'CUSTOMER',
  WATER_AUTHORITY = 'WATER_AUTHORITY',
  HEALTH_AUTHORITY = 'HEALTH_AUTHORITY',
  OPERATOR = 'OPERATOR',
  UTILITY = 'UTILITY',
  AREA_OFFICER = 'AREA_OFFICER',
}

export type ScreenCode = 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6';

export const SCREEN_LABELS: Record<ScreenCode, string> = {
  M1: 'Tổng quan toàn tỉnh',
  M2: 'Xếp hạng đơn vị',
  M3: 'Bản đồ & Chi tiết trạm',
  M4: 'Thiết bị & Vận hành',
  M5: 'Sự cố & Xử lý',
  M6: 'Báo cáo & Ngoại kiểm',
};

export interface RoleMeta {
  code: UserRole;
  label: string;
  shortLabel: string;
  scopeDescription: string;
  allowedScreens: ScreenCode[];
  canAssignIncident: boolean;
  canClosePhysicoIncident: boolean;
  canCloseMicrobioIncident: boolean;
  canFlagQaqc: boolean;
  canManageDevices: boolean;
  canInputExternalLab: boolean;
  canInputInternalLab: boolean;
  canSubmitExplanation: boolean;
  canUpdateThresholds: boolean;
  canExportReport: boolean;
  canManageComplaints: boolean;
  draftNote?: string;
}

export const ROLE_META_MAP: Record<UserRole, RoleMeta> = {
  [UserRole.CUSTOMER]: {
    code: UserRole.CUSTOMER,
    label: 'Lãnh đạo UBND tỉnh',
    shortLabel: 'Lãnh đạo tỉnh',
    scopeDescription: 'Toàn tỉnh · Xem toàn bộ các phân hệ giám sát · Không đóng sự cố',
    allowedScreens: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    canAssignIncident: true,
    canClosePhysicoIncident: false,
    canCloseMicrobioIncident: false,
    canFlagQaqc: false,
    canManageDevices: false,
    canInputExternalLab: false,
    canInputInternalLab: false,
    canSubmitExplanation: false,
    canUpdateThresholds: false,
    canExportReport: true,
    canManageComplaints: false,
    draftNote: 'Quyền giao việc của Khách hàng đang ở chế độ dự thảo cần xác nhận.',
  },
  [UserRole.WATER_AUTHORITY]: {
    code: UserRole.WATER_AUTHORITY,
    label: 'Cơ quan quản lý cấp nước (Sở Xây dựng)',
    shortLabel: 'CQ Quản lý cấp nước',
    scopeDescription: 'Toàn tỉnh · Quản lý cấp nước, giao việc và xác minh đóng sự cố',
    allowedScreens: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    canAssignIncident: true,
    canClosePhysicoIncident: true,
    canCloseMicrobioIncident: false,
    canFlagQaqc: false,
    canManageDevices: false,
    canInputExternalLab: false,
    canInputInternalLab: false,
    canSubmitExplanation: false,
    canUpdateThresholds: true,
    canExportReport: true,
    canManageComplaints: true,
  },
  [UserRole.HEALTH_AUTHORITY]: {
    code: UserRole.HEALTH_AUTHORITY,
    label: 'Cơ quan y tế (CDC / Sở Y tế)',
    shortLabel: 'Cơ quan Y tế',
    scopeDescription: 'Toàn tỉnh · Nhập ngoại kiểm, xét nghiệm và xử lý sự cố vi sinh',
    allowedScreens: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    canAssignIncident: true,
    canClosePhysicoIncident: false,
    canCloseMicrobioIncident: true,
    canFlagQaqc: false,
    canManageDevices: false,
    canInputExternalLab: true,
    canInputInternalLab: false,
    canSubmitExplanation: false,
    canUpdateThresholds: true,
    canExportReport: true,
    canManageComplaints: false,
  },
  [UserRole.OPERATOR]: {
    code: UserRole.OPERATOR,
    label: 'Đơn vị vận hành hệ thống',
    shortLabel: 'Đơn vị vận hành',
    scopeDescription: 'Toàn tỉnh · Quản trị thiết bị, bảo trì và kiểm soát QA/QC dữ liệu',
    allowedScreens: ['M1', 'M3', 'M4', 'M5'],
    canAssignIncident: false,
    canClosePhysicoIncident: false,
    canCloseMicrobioIncident: false,
    canFlagQaqc: true,
    canManageDevices: true,
    canInputExternalLab: false,
    canInputInternalLab: false,
    canSubmitExplanation: true,
    canUpdateThresholds: false,
    canExportReport: false,
    canManageComplaints: false,
    draftNote: 'Phạm vi màn hình của Đơn vị vận hành đang áp dụng cấu hình dự thảo.',
  },
  [UserRole.UTILITY]: {
    code: UserRole.UTILITY,
    label: 'Đơn vị cấp nước',
    shortLabel: 'Đơn vị cấp nước',
    scopeDescription: 'Phạm vi đơn vị cấp nước · Theo dõi chất lượng, giải trình và nội kiểm',
    allowedScreens: ['M1', 'M2', 'M3', 'M5', 'M6'],
    canAssignIncident: false,
    canClosePhysicoIncident: false,
    canCloseMicrobioIncident: false,
    canFlagQaqc: false,
    canManageDevices: false,
    canInputExternalLab: false,
    canInputInternalLab: true,
    canSubmitExplanation: true,
    canUpdateThresholds: false,
    canExportReport: true,
    canManageComplaints: false,
  },
  [UserRole.AREA_OFFICER]: {
    code: UserRole.AREA_OFFICER,
    label: 'Đơn vị phụ trách địa bàn',
    shortLabel: 'Phụ trách địa bàn',
    scopeDescription: 'Phạm vi địa bàn quản lý · Theo dõi chất lượng, sự cố và phản ánh dân',
    allowedScreens: ['M1', 'M3', 'M5'],
    canAssignIncident: false,
    canClosePhysicoIncident: false,
    canCloseMicrobioIncident: false,
    canFlagQaqc: false,
    canManageDevices: false,
    canInputExternalLab: false,
    canInputInternalLab: false,
    canSubmitExplanation: false,
    canUpdateThresholds: false,
    canExportReport: false,
    canManageComplaints: true,
    draftNote: 'Loại cảnh báo gửi tới Đơn vị phụ trách địa bàn cần xác nhận chính thức.',
  },
};

export enum ParameterCode {
  PH = 'PH',
  TURBIDITY = 'TURBIDITY',
  FREE_CHLORINE = 'FREE_CHLORINE',
  TOTAL_COLIFORM = 'TOTAL_COLIFORM',
  ECOLI = 'ECOLI',
  COLOR = 'COLOR',
  ODOR = 'ODOR',
  ARSENIC = 'ARSENIC',
  PERMANGANATE = 'PERMANGANATE',
  AMMONIUM = 'AMMONIUM',
}

export enum QaqcStatus {
  VALID = 'VALID',
  MAINTENANCE = 'MAINTENANCE',
  OUT_OF_RANGE = 'OUT_OF_RANGE',
  FLATLINE = 'FLATLINE',
  ANOMALY = 'ANOMALY',
  MANUAL_FLAGGED = 'MANUAL_FLAGGED',
}

export const QAQC_LABELS: Record<QaqcStatus, string> = {
  [QaqcStatus.VALID]: 'Hợp lệ',
  [QaqcStatus.MAINTENANCE]: 'Bảo trì',
  [QaqcStatus.OUT_OF_RANGE]: 'Ngoài dải đo',
  [QaqcStatus.FLATLINE]: 'Đứng yên >2 giờ',
  [QaqcStatus.ANOMALY]: 'Bất thường',
  [QaqcStatus.MANUAL_FLAGGED]: 'Gắn cờ thủ công',
};

export enum IncidentSeverity {
  RED = 'RED',
  YELLOW = 'YELLOW',
}

export enum IncidentCategory {
  PHYSICO_CHEMICAL = 'PHYSICO_CHEMICAL',
  MICROBIOLOGY = 'MICROBIOLOGY',
  SIGNAL_LOSS = 'SIGNAL_LOSS',
  CALIBRATION_DUE = 'CALIBRATION_DUE',
  DATA_DISCREPANCY = 'DATA_DISCREPANCY',
}

export enum IncidentWorkflowStatus {
  NEW = 'NEW',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  IN_PROGRESS = 'IN_PROGRESS',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  CLOSED = 'CLOSED',
}

export enum EscalationLevel {
  NONE = 'NONE',
  REMIND_1H = 'REMIND_1H',
  ESCALATE_4H = 'ESCALATE_4H',
  ESCALATE_24H = 'ESCALATE_24H',
}

export const WORKFLOW_STATUS_LABELS: Record<IncidentWorkflowStatus, string> = {
  [IncidentWorkflowStatus.NEW]: 'Mới',
  [IncidentWorkflowStatus.ACKNOWLEDGED]: 'Đã thông báo/tiếp nhận',
  [IncidentWorkflowStatus.IN_PROGRESS]: 'Đang xử lý',
  [IncidentWorkflowStatus.PENDING_VERIFICATION]: 'Chờ xác minh',
  [IncidentWorkflowStatus.CLOSED]: 'Đã đóng',
};

export const ESCALATION_LABELS: Record<EscalationLevel, string> = {
  [EscalationLevel.NONE]: 'Chưa leo thang',
  [EscalationLevel.REMIND_1H]: 'Nhắc việc (>1 giờ chưa tiếp nhận)',
  [EscalationLevel.ESCALATE_4H]: 'Báo CQ quản lý (>4 giờ chưa tiếp nhận)',
  [EscalationLevel.ESCALATE_24H]: 'Báo Khách hàng (>24 giờ chưa khắc phục)',
};

export const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  [IncidentCategory.PHYSICO_CHEMICAL]: 'Vượt ngưỡng hóa lý (Nhóm A)',
  [IncidentCategory.MICROBIOLOGY]: 'Vượt ngưỡng vi sinh (Coliform / E. coli)',
  [IncidentCategory.SIGNAL_LOSS]: 'Mất tín hiệu trạm (>30 phút)',
  [IncidentCategory.CALIBRATION_DUE]: 'Sắp/quá hạn hiệu chuẩn/kiểm định',
  [IncidentCategory.DATA_DISCREPANCY]: 'Lệch dữ liệu tự báo cáo (K8)',
};

export interface ParameterDefinition {
  code: ParameterCode;
  name: string;
  group: 'A' | 'B';
  unit: string;
  sourceType: 'IOT_AND_LAB' | 'LAB_ONLY';
  minValue: number | null;
  maxValue: number | null;
  exclusiveMax?: boolean;
  textRule?: string;
  thresholdDisplay: string;
  wqciWeight: number;
  deviceErrorMargin: number | null;
  sensorMinRange?: number;
  sensorMaxRange?: number;
}

export const GROUP_A_PARAMETERS: ParameterDefinition[] = [
  {
    code: ParameterCode.PH,
    name: 'pH',
    group: 'A',
    unit: '–',
    sourceType: 'IOT_AND_LAB',
    minValue: 6.0,
    maxValue: 8.5,
    thresholdDisplay: '6,0–8,5',
    wqciWeight: 2,
    deviceErrorMargin: 0.1,
    sensorMinRange: 0,
    sensorMaxRange: 14,
  },
  {
    code: ParameterCode.TURBIDITY,
    name: 'Độ đục',
    group: 'A',
    unit: 'NTU',
    sourceType: 'IOT_AND_LAB',
    minValue: 0,
    maxValue: 2.0,
    thresholdDisplay: '≤ 2 NTU',
    wqciWeight: 2,
    deviceErrorMargin: 0.15,
    sensorMinRange: 0,
    sensorMaxRange: 100,
  },
  {
    code: ParameterCode.FREE_CHLORINE,
    name: 'Clo dư tự do',
    group: 'A',
    unit: 'mg/L',
    sourceType: 'IOT_AND_LAB',
    minValue: 0.2,
    maxValue: 1.0,
    thresholdDisplay: '0,2–1,0 mg/L',
    wqciWeight: 2,
    deviceErrorMargin: 0.05,
    sensorMinRange: 0,
    sensorMaxRange: 5,
  },
  {
    code: ParameterCode.TOTAL_COLIFORM,
    name: 'Coliform tổng số',
    group: 'A',
    unit: 'CFU/100 mL',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 1,
    exclusiveMax: true,
    thresholdDisplay: '< 1 CFU/100 mL',
    wqciWeight: 3,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.ECOLI,
    name: 'E. coli / Coliform chịu nhiệt',
    group: 'A',
    unit: 'CFU/100 mL',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 1,
    exclusiveMax: true,
    thresholdDisplay: '< 1 CFU/100 mL',
    wqciWeight: 3,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.COLOR,
    name: 'Màu sắc',
    group: 'A',
    unit: 'TCU',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 15,
    thresholdDisplay: '≤ 15 TCU',
    wqciWeight: 1,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.ODOR,
    name: 'Mùi',
    group: 'A',
    unit: '–',
    sourceType: 'LAB_ONLY',
    minValue: null,
    maxValue: null,
    textRule: 'Không có mùi lạ',
    thresholdDisplay: 'Không có mùi lạ',
    wqciWeight: 1,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.ARSENIC,
    name: 'Asen (As)',
    group: 'A',
    unit: 'mg/L',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 0.01,
    thresholdDisplay: '≤ 0,01 mg/L',
    wqciWeight: 1,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.PERMANGANATE,
    name: 'Chỉ số Permanganat',
    group: 'A',
    unit: 'mg/L',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 2.0,
    thresholdDisplay: '≤ 2 mg/L',
    wqciWeight: 1,
    deviceErrorMargin: null,
  },
  {
    code: ParameterCode.AMMONIUM,
    name: 'Amoni (tính theo N)',
    group: 'A',
    unit: 'mg/L',
    sourceType: 'LAB_ONLY',
    minValue: 0,
    maxValue: 1.0,
    thresholdDisplay: '≤ 1 mg/L',
    wqciWeight: 1,
    deviceErrorMargin: null,
  },
];

export const PARAMETER_MAP: Record<string, ParameterDefinition> = Object.fromEntries(
  GROUP_A_PARAMETERS.map((p) => [p.code, p]),
);
