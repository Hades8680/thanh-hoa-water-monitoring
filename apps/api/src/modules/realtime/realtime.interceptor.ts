import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { NotificationTone, RealtimeService, RealtimeTopic } from './realtime.service';

const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

const WORKFLOW_VI: Record<string, string> = {
  NEW: 'Mới phát sinh',
  ACKNOWLEDGED: 'Đã tiếp nhận / Giao việc',
  IN_PROGRESS: 'Đang xử lý',
  PENDING_VERIFICATION: 'Chờ xác minh',
  CLOSED: 'Đã đóng',
};

const ROLE_VI: Record<string, string> = {
  CUSTOMER: 'Lãnh đạo tỉnh',
  WATER_AUTHORITY: 'CQ Quản lý cấp nước',
  HEALTH_AUTHORITY: 'Cơ quan Y tế',
  OPERATOR: 'Đơn vị vận hành',
  UTILITY: 'Đơn vị cấp nước',
  AREA_OFFICER: 'Phụ trách địa bàn',
};

const COMPLAINT_STATUS_VI: Record<string, string> = {
  NEW: 'Mới tiếp nhận',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã xử lý',
};

function buildEventMeta(
  method: string,
  cleanUrl: string,
  actorName: string,
  data: any,
): {
  type: RealtimeTopic;
  title: string;
  message: string;
  tone: NotificationTone;
  href: string;
  utilityId?: string | null;
  areaId?: string | null;
  silent?: boolean;
} | null {
  if (cleanUrl.includes('/auth/')) return null;

  // 1. Citizen complaints
  if (cleanUrl.includes('/incidents/complaints')) {
    const code = data?.code || '';
    const areaName = data?.area?.name || '';
    const utilityId = data?.utilityId ?? data?.utility?.id ?? null;
    const areaId = data?.areaId ?? data?.area?.id ?? null;
    if (method === 'POST') {
      return {
        type: 'COMPLAINTS',
        title: `Phản ánh người dân mới${code ? ` (${code})` : ''}`,
        message: `${actorName} vừa ghi nhận phản ánh${areaName ? ` tại ${areaName}` : ''}.`,
        tone: 'WARNING',
        href: '/incidents?tab=complaints',
        utilityId,
        areaId,
      };
    }
    const statusLabel = COMPLAINT_STATUS_VI[data?.status] || 'cập nhật';
    return {
      type: 'COMPLAINTS',
      title: `Cập nhật phản ánh ${code}`.trim(),
      message: `${actorName} đã chuyển phản ánh sang trạng thái "${statusLabel}".`,
      tone: data?.status === 'RESOLVED' ? 'SUCCESS' : 'INFO',
      href: '/incidents?tab=complaints',
      utilityId,
      areaId,
    };
  }

  // 2. Incident workflow actions
  if (cleanUrl.includes('/incidents/')) {
    const inc = data?.incident ?? data;
    const code = inc?.code || 'sự cố';
    const id = inc?.id;
    const href = id ? `/incidents?id=${id}` : '/incidents';
    const utilityId = inc?.utilityId ?? inc?.utility?.id ?? null;
    const areaId = inc?.areaId ?? inc?.area?.id ?? null;

    if (cleanUrl.endsWith('/assign')) {
      const target =
        inc?.assignedToUser?.fullName ||
        ROLE_VI[inc?.assignedToRole] ||
        'đơn vị phụ trách';
      return {
        type: 'INCIDENTS',
        title: `Giao việc xử lý ${code}`,
        message: `${actorName} vừa giao sự cố ${code} cho ${target}.`,
        tone: 'INFO',
        href,
        utilityId,
        areaId,
      };
    }

    if (cleanUrl.endsWith('/progress')) {
      const stLabel = WORKFLOW_VI[inc?.workflowStatus] || 'cập nhật tiến độ';
      return {
        type: 'INCIDENTS',
        title: `Cập nhật tiến độ ${code}`,
        message: `${actorName} đã chuyển ${code} sang "${stLabel}".`,
        tone: inc?.workflowStatus === 'PENDING_VERIFICATION' ? 'WARNING' : 'INFO',
        href,
        utilityId,
        areaId,
      };
    }

    if (cleanUrl.endsWith('/verify-close')) {
      const closed = inc?.workflowStatus === 'CLOSED';
      return {
        type: 'INCIDENTS',
        title: closed ? `Đã xác minh & đóng ${code}` : `Trả lại xác minh ${code}`,
        message: closed
          ? `${actorName} đã xác minh đạt chuẩn và đóng sự cố ${code}.`
          : `${actorName} xác minh chưa đạt, trả ${code} về bước Đang xử lý.`,
        tone: closed ? 'SUCCESS' : 'DANGER',
        href,
        utilityId,
        areaId,
      };
    }
  }

  // 3. Reports, Lab Samples & Follow-ups
  if (cleanUrl.includes('/reports/')) {
    if (cleanUrl.includes('/follow-ups/')) {
      return {
        type: 'REPORTS',
        title: 'Hoàn thành lấy mẫu hậu kiểm',
        message: `${actorName} vừa xác nhận hoàn thành lịch lấy mẫu hậu kiểm.`,
        tone: 'SUCCESS',
        href: '/reports',
        utilityId: data?.utilityId ?? null,
      };
    }
    const createdInc = data?.incidentCreated ?? data?.incidentsCreated?.[0];
    if (createdInc) {
      return {
        type: 'INCIDENTS',
        title: `Cảnh báo Đỏ từ mẫu xét nghiệm (${createdInc.code})`,
        message: `${actorName} nhập mẫu vượt ngưỡng — đã tạo sự cố ${createdInc.code}.`,
        tone: 'DANGER',
        href: createdInc.id ? `/incidents?id=${createdInc.id}` : '/incidents',
        utilityId: createdInc.utilityId ?? null,
        areaId: createdInc.areaId ?? null,
      };
    }
    const sampleCode = data?.sample?.sampleCode || data?.sampleCode;
    return {
      type: 'REPORTS',
      title: 'Cập nhật kết quả xét nghiệm Lab',
      message: `${actorName} vừa lưu kết quả xét nghiệm${sampleCode ? ` (${sampleCode})` : ''}.`,
      tone: 'SUCCESS',
      href: '/reports',
      utilityId: data?.sample?.plant?.utilityId ?? null,
    };
  }

  // 4. Devices & Maintenance
  if (cleanUrl.includes('/devices')) {
    if (cleanUrl.includes('/renew-calibration')) {
      return {
        type: 'DEVICES',
        title: 'Gia hạn hiệu chuẩn / kiểm định',
        message: `${actorName} vừa cập nhật hạn hiệu chuẩn thiết bị ${data?.serialNumber || ''}.`.trim(),
        tone: 'SUCCESS',
        href: '/devices',
      };
    }
    return {
      type: 'DEVICES',
      title: method === 'POST' ? 'Tạo ticket bảo trì thiết bị' : 'Cập nhật ticket bảo trì',
      message: `${actorName} vừa ${method === 'POST' ? 'tạo mới' : 'cập nhật'} hồ sơ bảo trì thiết bị.`,
      tone: 'INFO',
      href: '/devices',
    };
  }

  // 5. Station QA/QC Flagging
  if (cleanUrl.includes('/stations')) {
    return {
      type: 'STATIONS',
      title: 'Gắn cờ kiểm soát QA/QC dữ liệu',
      message: `${actorName} vừa gắn cờ QA/QC bản ghi đo tại trạm quan trắc.`,
      tone: 'WARNING',
      href: '/stations',
    };
  }

  // 6. Threshold updates
  if (cleanUrl.includes('/audit/parameters')) {
    return {
      type: 'AUDIT',
      title: 'Điều chỉnh ngưỡng quy chuẩn',
      message: `${actorName} vừa cập nhật ngưỡng thông số ${data?.name || ''}.`.trim(),
      tone: 'WARNING',
      href: '/reports',
    };
  }

  // 7. IoT Ingest
  if (cleanUrl.includes('/ingest')) {
    if (data?.incidentCreated) {
      const inc = data.incidentCreated;
      return {
        type: 'INCIDENTS',
        title: `Cảnh báo Đỏ tự động (${inc.code})`,
        message: inc.triggerSummary || `Phát hiện vượt ngưỡng liên tục ≥15 phút (${inc.code}).`,
        tone: 'DANGER',
        href: `/incidents?id=${inc.id}`,
        utilityId: inc.utilityId ?? null,
        areaId: inc.areaId ?? null,
      };
    }
    return {
      type: 'INGEST',
      title: 'Cập nhật dữ liệu quan trắc',
      message: 'Hệ thống vừa tiếp nhận bản ghi đo trực tuyến mới.',
      tone: 'INFO',
      href: '/stations',
      silent: true,
    };
  }

  return null;
}

@Injectable()
export class RealtimeBroadcastInterceptor implements NestInterceptor {
  constructor(private readonly realtimeService: RealtimeService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const req = context.switchToHttp().getRequest();
    const method: string = (req?.method || '').toUpperCase();
    const cleanUrl: string = (req?.originalUrl || req?.url || '').split('?')[0];

    if (!MUTATION_METHODS.has(method)) {
      return next.handle();
    }

    return next.handle().pipe(
      tap((responseData) => {
        const user = req?.user;
        const actorName = user?.fullName || 'Hệ thống';
        const meta = buildEventMeta(method, cleanUrl, actorName, responseData);
        if (!meta) return;

        this.realtimeService.emit({
          ...meta,
          path: cleanUrl,
          actorId: user?.id ?? null,
          actorName,
          actorRole: user?.role ?? null,
        });
      }),
    );
  }
}
