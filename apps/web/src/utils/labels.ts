import { PARAMETER_MAP } from '@water/shared';

export function getParameterLabel(code?: string | null): string {
  if (!code) return '—';
  return PARAMETER_MAP[code]?.name ?? code;
}

export const SAMPLE_TYPE_LABELS: Record<string, string> = {
  INTERNAL_CHECK: 'Nội kiểm',
  EXTERNAL_INSPECTION: 'Ngoại kiểm (Y tế)',
  RECHECK_RESERVOIR: 'Tái kiểm tại bể',
  RECHECK_TAP: 'Tái kiểm tại vòi',
  HANDHELD: 'Bộ đo cầm tay',
};

export const INPUT_CHANNEL_LABELS: Record<string, string> = {
  MANUAL: 'Nhập tay',
  EXCEL: 'Import Excel',
  API: 'API tự động',
};

export const MAINTENANCE_TYPE_LABELS: Record<string, string> = {
  CALIBRATION: 'Hiệu chuẩn / Kiểm định',
  REPAIR: 'Sửa chữa thiết bị',
  SIGNAL_LOSS: 'Mất tín hiệu / Kết nối',
  ROUTINE: 'Bảo trì định kỳ',
};

export const MAINTENANCE_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Đang mở',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Hoàn thành',
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CLOSE_INCIDENT: 'Đóng sự cố',
  REJECT_INCIDENT_VERIFICATION: 'Trả lại xác minh sự cố',
  ASSIGN_INCIDENT: 'Giao việc xử lý',
  FLAG_MEASUREMENT: 'Gắn cờ QA/QC dữ liệu',
  CREATE_LAB_SAMPLE: 'Nhập mẫu xét nghiệm',
  EXPORT_REPORT: 'Xuất báo cáo',
  UPDATE_THRESHOLD: 'Cập nhật ngưỡng quy chuẩn',
  COMPLETE_FOLLOW_UP: 'Hoàn thành lịch lấy mẫu hậu kiểm',
  CREATE_MAINTENANCE_TICKET: 'Tạo ticket bảo trì',
  UPDATE_MAINTENANCE_TICKET: 'Cập nhật ticket bảo trì',
  RENEW_CALIBRATION: 'Gia hạn hiệu chuẩn/kiểm định',
};

export const ROLE_SHORT_LABELS: Record<string, string> = {
  CUSTOMER: 'Lãnh đạo tỉnh',
  WATER_AUTHORITY: 'CQ Quản lý cấp nước',
  HEALTH_AUTHORITY: 'Cơ quan Y tế',
  OPERATOR: 'Đơn vị vận hành',
  UTILITY: 'Đơn vị cấp nước',
  AREA_OFFICER: 'Phụ trách địa bàn',
  SYSTEM: 'Hệ thống tự động',
};

export function formatSlaCountdown(deadlineIso?: string | null): {
  text: string;
  isOverdue: boolean;
} | null {
  if (!deadlineIso) return null;
  const diffMs = new Date(deadlineIso).getTime() - Date.now();
  const absMins = Math.floor(Math.abs(diffMs) / 60000);
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  if (diffMs < 0) {
    return {
      text: hours > 0 ? `Quá hạn ${hours} giờ ${mins} phút` : `Quá hạn ${mins} phút`,
      isOverdue: true,
    };
  }
  return {
    text: hours > 0 ? `Còn ${hours} giờ ${mins} phút` : `Còn ${mins} phút`,
    isOverdue: false,
  };
}

export function getNowLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
