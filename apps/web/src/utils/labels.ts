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
  UNDO_ASSIGN_INCIDENT: 'Hoàn tác / Thu hồi giao việc',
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

export function getDefaultRoleTaskGuide(role?: string | null, category?: string | null): string {
  switch (role) {
    case 'HEALTH_AUTHORITY':
      return category === 'MICROBIOLOGY'
        ? 'Lấy mẫu ngoại kiểm/tái kiểm vi sinh, xác minh kết quả đạt chuẩn và đóng sự cố.'
        : 'Phối hợp đánh giá nguy cơ vệ sinh nguồn nước, kiểm tra mẫu xét nghiệm và xác minh kết quả.';
    case 'WATER_AUTHORITY':
      return 'Đôn đốc đơn vị cấp nước khắc phục, kiểm tra ổn định thông số ≥ 6 giờ và xác minh đóng sự cố.';
    case 'OPERATOR':
      return 'Kiểm tra thiết bị quan trắc/kết nối tại hiện trường, lập ticket bảo trì và phục hồi truyền dữ liệu.';
    case 'UTILITY':
      return 'Kiểm tra nguyên nhân tại nhà máy/mạng lưới, triển khai khắc phục, gửi giải trình và chuyển Chờ xác minh.';
    case 'AREA_OFFICER':
      return 'Theo dõi tình hình cấp nước trên địa bàn, phối hợp xác minh thực địa và phản hồi người dân.';
    default:
      return 'Theo dõi tiến độ khắc phục và đôn đốc các đơn vị liên quan xử lý đúng hạn.';
  }
}
