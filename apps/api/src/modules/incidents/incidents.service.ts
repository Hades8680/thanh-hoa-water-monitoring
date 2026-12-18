import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ComplaintChannel,
  ComplaintStatus,
  FollowUpStatus,
  FollowUpType,
  IncidentCategory,
  IncidentSeverity,
  IncidentWorkflowStatus,
  MeasurementSource,
  NotificationChannel,
  NotificationLevel,
  QaqcStatus,
  UserRole,
} from '@prisma/client';
import { buildComplaintScope, buildIncidentScope } from '../../common/scope.helper';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listIncidents(
    user: AuthUser,
    filters: {
      severity?: IncidentSeverity;
      workflowStatus?: IncidentWorkflowStatus;
      category?: IncidentCategory;
      search?: string;
      assignedRole?: string;
      assignedOnly?: boolean;
    },
  ) {
    const scope = buildIncidentScope(user);
    const incidents = await this.prisma.incident.findMany({
      where: {
        ...scope,
        ...(filters.severity ? { severity: filters.severity } : {}),
        ...(filters.workflowStatus ? { workflowStatus: filters.workflowStatus } : {}),
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.assignedRole === 'UNASSIGNED'
          ? { assignedToRole: null }
          : filters.assignedRole
            ? { assignedToRole: filters.assignedRole as UserRole }
            : {}),
        ...(filters.search
          ? {
              OR: [
                { code: { contains: filters.search, mode: 'insensitive' } },
                { triggerSummary: { contains: filters.search, mode: 'insensitive' } },
                { utility: { name: { contains: filters.search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        station: { select: { id: true, code: true, name: true } },
        plant: { select: { id: true, code: true, name: true } },
        utility: { select: { id: true, code: true, name: true } },
        area: { select: { id: true, code: true, name: true } },
        assignedToUser: { select: { id: true, fullName: true, role: true } },
        closedBy: { select: { id: true, fullName: true, role: true } },
        followUps: true,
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
      orderBy: [{ workflowStatus: 'asc' }, { severity: 'asc' }, { updatedAt: 'desc' }],
    });

    const enriched = incidents.map((inc) => {
      const latestEv = inc.events[0] ?? null;
      const latestAssignEv =
        inc.assignedToRole && latestEv && latestEv.action.startsWith('Giao việc') ? latestEv : null;
      const isAssignedToMe =
        inc.workflowStatus !== IncidentWorkflowStatus.CLOSED &&
        (inc.assignedToUserId === user.id || inc.assignedToRole === user.role);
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

    const visibleItems = filters.assignedOnly
      ? enriched.filter((i) => i.isAssignedToMe)
      : enriched;

    return {
      updatedAt: new Date().toISOString(),
      counts: {
        total: enriched.length,
        open: enriched.filter((i) => i.workflowStatus !== IncidentWorkflowStatus.CLOSED).length,
        redOpen: enriched.filter(
          (i) =>
            i.severity === IncidentSeverity.RED &&
            i.workflowStatus !== IncidentWorkflowStatus.CLOSED,
        ).length,
        pendingVerification: enriched.filter(
          (i) => i.workflowStatus === IncidentWorkflowStatus.PENDING_VERIFICATION,
        ).length,
        closed: enriched.filter((i) => i.workflowStatus === IncidentWorkflowStatus.CLOSED).length,
        assignedToMe: enriched.filter((i) => i.isAssignedToMe).length,
      },
      items: visibleItems,
    };
  }

  private async loadAndCheckAccess(id: string, user: AuthUser) {
    const incident = await this.prisma.incident.findUnique({
      where: { id },
      include: {
        station: true,
        plant: true,
        utility: true,
        area: true,
        assignedToUser: { select: { id: true, fullName: true, role: true } },
        closedBy: { select: { id: true, fullName: true, role: true } },
        events: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, fullName: true, role: true } } },
        },
        notifications: { orderBy: { sentAt: 'desc' } },
        followUps: { orderBy: { dueDate: 'asc' } },
        complaints: true,
      },
    });
    if (!incident) {
      throw new NotFoundException('Không tìm thấy hồ sơ sự cố');
    }
    if (user.role === UserRole.UTILITY && user.utilityId && incident.utilityId !== user.utilityId) {
      throw new ForbiddenException('Đơn vị cấp nước chỉ được xem sự cố thuộc phạm vi của mình.');
    }
    if (user.role === UserRole.AREA_OFFICER && user.areaId && incident.areaId !== user.areaId) {
      throw new ForbiddenException('Đơn vị phụ trách địa bàn chỉ được xem sự cố trong địa bàn.');
    }
    return incident;
  }

  async getIncidentDetail(id: string, user: AuthUser) {
    const incident = await this.loadAndCheckAccess(id, user);

    // Check >= 6h stability for online measurements on this station & parameter
    let stabilityCheck: {
      checked: boolean;
      stableHours: number;
      meetsSixHourRule: boolean;
      recentLabPassing: boolean;
      note: string;
    } = {
      checked: false,
      stableHours: 0,
      meetsSixHourRule: false,
      recentLabPassing: false,
      note: 'Không áp dụng đo online liên tục.',
    };

    if (incident.stationId && incident.parameterCode) {
      const recentMeas = await this.prisma.measurement.findMany({
        where: {
          stationId: incident.stationId,
          parameterCode: incident.parameterCode,
          source: MeasurementSource.INDEPENDENT_IOT,
          qaqcStatus: QaqcStatus.VALID,
          measuredAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) },
        },
        orderBy: { measuredAt: 'desc' },
      });

      if (recentMeas.length > 0) {
        let oldestConsecutiveCompliant = recentMeas[0].measuredAt;
        let allLatestCompliant = recentMeas[0].isCompliant;
        if (allLatestCompliant) {
          for (const m of recentMeas) {
            if (m.isCompliant) {
              oldestConsecutiveCompliant = m.measuredAt;
            } else {
              break;
            }
          }
        }
        const stableHours = allLatestCompliant
          ? Number(
              (
                (recentMeas[0].measuredAt.getTime() - oldestConsecutiveCompliant.getTime()) /
                3600000
              ).toFixed(1),
            )
          : 0;

        const passingLab = await this.prisma.labSample.findFirst({
          where: {
            plantId: incident.plantId ?? undefined,
            sampledAt: { gte: incident.createdAt },
            overallCompliant: true,
          },
          orderBy: { sampledAt: 'desc' },
        });

        stabilityCheck = {
          checked: true,
          stableHours,
          meetsSixHourRule: stableHours >= 6,
          recentLabPassing: Boolean(passingLab),
          note:
            stableHours >= 6
              ? `Dữ liệu online đạt chuẩn ổn định liên tục ${stableHours} giờ (≥ 6 giờ).`
              : `Dữ liệu online mới ổn định ${stableHours} giờ (yêu cầu ≥ 6 giờ và/hoặc mẫu lab đạt).`,
        };
      }
    }

    let triggerLabSample: any = null;
    if (incident.triggerSource === 'LAB_SAMPLE' && incident.triggerRecordId) {
      triggerLabSample = await this.prisma.labSample.findUnique({
        where: { id: incident.triggerRecordId },
        include: {
          results: true,
          plant: { select: { id: true, name: true } },
        },
      });
    }

    const latestAssignOrUndoEv = [...incident.events]
      .reverse()
      .find(
        (ev) =>
          ev.action.startsWith('Giao việc') || ev.action.startsWith('Hoàn tác giao việc'),
      );
    const latestAssignEv =
      incident.assignedToRole &&
      latestAssignOrUndoEv &&
      latestAssignOrUndoEv.action.startsWith('Giao việc')
        ? latestAssignOrUndoEv
        : null;
    const isAssignedToMe =
      incident.workflowStatus !== IncidentWorkflowStatus.CLOSED &&
      (incident.assignedToUserId === user.id || incident.assignedToRole === user.role);

    return {
      ...incident,
      isAssignedToMe,
      canUndoAssign:
        incident.workflowStatus !== IncidentWorkflowStatus.CLOSED &&
        Boolean(incident.assignedToRole || incident.assignedToUserId),
      latestAssignment: latestAssignEv
        ? {
            assignedByName: latestAssignEv.actor?.fullName || 'Hệ thống tự động',
            assignedByRole: latestAssignEv.actor?.role || 'SYSTEM',
            assignedAt: latestAssignEv.createdAt,
            action: latestAssignEv.action,
            directiveNote: latestAssignEv.note,
          }
        : null,
      stabilityCheck,
      triggerLabSample,
    };
  }

  async assignIncident(
    id: string,
    payload: { assignedToRole?: UserRole; note?: string },
    user: AuthUser,
  ) {
    const incident = await this.loadAndCheckAccess(id, user);
    if (incident.workflowStatus === IncidentWorkflowStatus.CLOSED) {
      throw new BadRequestException('Sự cố đã đóng, không thể giao việc lại.');
    }

    const targetRole = payload.assignedToRole ?? UserRole.UTILITY;
    const assignee = await this.prisma.user.findFirst({
      where: {
        role: targetRole,
        ...(targetRole === UserRole.UTILITY ? { utilityId: incident.utilityId } : {}),
        isActive: true,
      },
    });

    const nextStatus =
      incident.workflowStatus === IncidentWorkflowStatus.NEW
        ? IncidentWorkflowStatus.ACKNOWLEDGED
        : incident.workflowStatus;

    const ROLE_VI_LABELS: Record<string, string> = {
      CUSTOMER: 'Khách hàng (UBND tỉnh)',
      WATER_AUTHORITY: 'CQ Quản lý cấp nước',
      HEALTH_AUTHORITY: 'Cơ quan Y tế',
      OPERATOR: 'Đơn vị vận hành',
      UTILITY: 'Đơn vị cấp nước',
      AREA_OFFICER: 'Đơn vị phụ trách địa bàn',
    };

    const now = new Date();
    const targetName = assignee?.fullName || ROLE_VI_LABELS[targetRole] || targetRole;
    const assignNoteText = payload.note?.trim();

    const updated = await this.prisma.incident.update({
      where: { id },
      data: {
        assignedToRole: targetRole,
        assignedToUserId: assignee?.id ?? null,
        workflowStatus: nextStatus,
        updatedAt: now,
        events: {
          create: {
            actorId: user.id,
            action: `Giao việc xử lý cho ${ROLE_VI_LABELS[targetRole] || targetRole}${assignee ? ` (${assignee.fullName})` : ''}`,
            fromStatus: incident.workflowStatus,
            toStatus: nextStatus,
            note: assignNoteText || null,
            createdAt: now,
          },
        },
        notifications: {
          create: {
            level:
              incident.severity === IncidentSeverity.RED
                ? NotificationLevel.RED
                : NotificationLevel.YELLOW,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: targetRole,
            recipientName: targetName,
            message: `[GIAO VIỆC] ${incident.code}: ${user.fullName} giao xử lý cho ${targetName}${assignNoteText ? ` — ${assignNoteText}` : ''}.`,
            sentAt: now,
          },
        },
      },
    });

    await this.auditService.log({
      user,
      action: 'ASSIGN_INCIDENT',
      entityType: 'Incident',
      entityId: incident.code,
      beforeJson: {
        assignedToRole: incident.assignedToRole,
        assignedToUserId: incident.assignedToUserId,
        status: incident.workflowStatus,
      },
      afterJson: {
        assignedToRole: targetRole,
        assignedToUserId: assignee?.id ?? null,
        status: nextStatus,
      },
      reason: payload.note || 'Giao việc xử lý sự cố',
    });

    return updated;
  }

  async undoAssignIncident(
    id: string,
    payload: { reason?: string },
    user: AuthUser,
  ) {
    const incident = await this.loadAndCheckAccess(id, user);
    if (incident.workflowStatus === IncidentWorkflowStatus.CLOSED) {
      throw new BadRequestException('Sự cố đã đóng, không thể hoàn tác giao việc.');
    }
    if (!incident.assignedToRole && !incident.assignedToUserId) {
      throw new BadRequestException('Sự cố hiện chưa được phân công cho đơn vị nào để hoàn tác.');
    }

    const ROLE_VI_LABELS: Record<string, string> = {
      CUSTOMER: 'Khách hàng (UBND tỉnh)',
      WATER_AUTHORITY: 'CQ Quản lý cấp nước',
      HEALTH_AUTHORITY: 'Cơ quan Y tế',
      OPERATOR: 'Đơn vị vận hành',
      UTILITY: 'Đơn vị cấp nước',
      AREA_OFFICER: 'Đơn vị phụ trách địa bàn',
    };

    const latestAssignAudit = await this.prisma.auditLog.findFirst({
      where: {
        entityType: 'Incident',
        entityId: incident.code,
        action: { in: ['ASSIGN_INCIDENT', 'UNDO_ASSIGN_INCIDENT'] },
      },
      orderBy: { createdAt: 'desc' },
    });

    let prevRole: UserRole | null = null;
    let prevUserId: string | null = null;
    let nextStatus: IncidentWorkflowStatus = incident.workflowStatus;

    if (latestAssignAudit?.action === 'ASSIGN_INCIDENT') {
      const before = (latestAssignAudit.beforeJson ?? {}) as {
        assignedToRole?: UserRole | null;
        assignedToUserId?: string | null;
        status?: IncidentWorkflowStatus;
      };
      prevRole = before.assignedToRole ?? null;
      prevUserId = before.assignedToUserId ?? null;
      if (prevRole && !prevUserId) {
        const resolvedPrev = await this.prisma.user.findFirst({
          where: {
            role: prevRole,
            ...(prevRole === UserRole.UTILITY ? { utilityId: incident.utilityId } : {}),
            isActive: true,
          },
          select: { id: true },
        });
        prevUserId = resolvedPrev?.id ?? null;
      }
      if (
        before.status === IncidentWorkflowStatus.NEW &&
        incident.workflowStatus === IncidentWorkflowStatus.ACKNOWLEDGED &&
        !incident.explanation &&
        !incident.correctiveAction
      ) {
        nextStatus = IncidentWorkflowStatus.NEW;
      }
    } else if (
      incident.workflowStatus === IncidentWorkflowStatus.ACKNOWLEDGED &&
      !incident.explanation &&
      !incident.correctiveAction
    ) {
      nextStatus = IncidentWorkflowStatus.NEW;
    }

    // Avoid restoring to the exact same role/user if someone assigned twice to the same role
    if (prevRole === incident.assignedToRole && prevUserId === incident.assignedToUserId) {
      prevRole = null;
      prevUserId = null;
    }

    const restoredUser = prevUserId
      ? await this.prisma.user.findUnique({
          where: { id: prevUserId },
          select: { id: true, fullName: true },
        })
      : null;

    const recalledName =
      incident.assignedToUser?.fullName ||
      (incident.assignedToRole ? ROLE_VI_LABELS[incident.assignedToRole] || incident.assignedToRole : 'Đơn vị trước đó');
    const restoredName =
      restoredUser?.fullName ||
      (prevRole ? ROLE_VI_LABELS[prevRole] || prevRole : 'Chưa phân công');

    const now = new Date();
    const reasonText = payload.reason?.trim() || 'Thu hồi do giao nhầm đơn vị phụ trách';

    const updated = await this.prisma.incident.update({
      where: { id },
      data: {
        assignedToRole: prevRole,
        assignedToUserId: prevUserId,
        workflowStatus: nextStatus,
        updatedAt: now,
        events: {
          create: {
            actorId: user.id,
            action: `Hoàn tác giao việc (thu hồi từ ${recalledName} → ${restoredName})`,
            fromStatus: incident.workflowStatus,
            toStatus: nextStatus,
            note: reasonText,
            createdAt: now,
          },
        },
        notifications: {
          create: {
            level:
              incident.severity === IncidentSeverity.RED
                ? NotificationLevel.RED
                : NotificationLevel.YELLOW,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: incident.assignedToRole ?? UserRole.WATER_AUTHORITY,
            recipientName: recalledName,
            message: `[THU HỒI GIAO VIỆC] ${incident.code}: ${user.fullName} đã thu hồi lệnh giao việc từ ${recalledName} → ${restoredName} — ${reasonText}.`,
            sentAt: now,
          },
        },
      },
    });

    await this.auditService.log({
      user,
      action: 'UNDO_ASSIGN_INCIDENT',
      entityType: 'Incident',
      entityId: incident.code,
      beforeJson: {
        assignedToRole: incident.assignedToRole,
        assignedToUserId: incident.assignedToUserId,
        status: incident.workflowStatus,
      },
      afterJson: {
        assignedToRole: prevRole,
        assignedToUserId: prevUserId,
        status: nextStatus,
      },
      reason: reasonText,
    });

    return {
      ...updated,
      recalledName,
      restoredName,
    };
  }

  async updateProgress(
    id: string,
    payload: {
      workflowStatus?: IncidentWorkflowStatus;
      explanation?: string;
      correctiveAction?: string;
      verificationEvidence?: string;
      note?: string;
    },
    user: AuthUser,
  ) {
    const incident = await this.loadAndCheckAccess(id, user);
    if (incident.workflowStatus === IncidentWorkflowStatus.CLOSED) {
      throw new BadRequestException('Sự cố đã đóng.');
    }
    if (payload.workflowStatus === IncidentWorkflowStatus.CLOSED) {
      throw new BadRequestException('Vui lòng sử dụng quy trình xác minh & đóng sự cố.');
    }

    const nextStatus = payload.workflowStatus ?? IncidentWorkflowStatus.IN_PROGRESS;

    const noteParts: string[] = [];
    if (payload.note?.trim()) {
      noteParts.push(payload.note.trim());
    } else if (nextStatus === IncidentWorkflowStatus.PENDING_VERIFICATION) {
      if (payload.correctiveAction?.trim()) {
        noteParts.push(`Khắc phục: ${payload.correctiveAction.trim()}`);
      }
      if (payload.verificationEvidence?.trim()) {
        noteParts.push(`Bằng chứng: ${payload.verificationEvidence.trim()}`);
      }
      if (noteParts.length === 0 && payload.explanation?.trim()) {
        noteParts.push(`Giải trình: ${payload.explanation.trim()}`);
      }
    } else {
      if (payload.explanation?.trim()) {
        noteParts.push(`Giải trình: ${payload.explanation.trim()}`);
      }
      if (payload.correctiveAction?.trim()) {
        noteParts.push(`Khắc phục: ${payload.correctiveAction.trim()}`);
      }
    }

    const updated = await this.prisma.incident.update({
      where: { id },
      data: {
        workflowStatus: nextStatus,
        explanation: payload.explanation !== undefined ? payload.explanation : incident.explanation,
        correctiveAction:
          payload.correctiveAction !== undefined
            ? payload.correctiveAction
            : incident.correctiveAction,
        verificationEvidence:
          payload.verificationEvidence !== undefined
            ? payload.verificationEvidence
            : incident.verificationEvidence,
        events: {
          create: {
            actorId: user.id,
            action:
              nextStatus === IncidentWorkflowStatus.PENDING_VERIFICATION
                ? 'Hoàn tất khắc phục, gửi bằng chứng chờ xác minh'
                : nextStatus === IncidentWorkflowStatus.ACKNOWLEDGED
                  ? 'Tiếp nhận sự cố'
                  : 'Cập nhật giải trình và tiến độ khắc phục',
            fromStatus: incident.workflowStatus,
            toStatus: nextStatus,
            note: noteParts.length > 0 ? noteParts.join(' · ') : null,
          },
        },
      },
    });

    return updated;
  }

  async verifyOrClose(
    id: string,
    payload: {
      approved: boolean;
      closeBasis: string;
      verificationEvidence?: string;
    },
    user: AuthUser,
  ) {
    const incident = await this.loadAndCheckAccess(id, user);

    // PRD Section 2: CUSTOMER cannot close incidents!
    if (user.role === UserRole.CUSTOMER) {
      throw new ForbiddenException('Tài khoản Lãnh đạo tỉnh không có thẩm quyền đóng sự cố.');
    }
    if (
      incident.category === IncidentCategory.MICROBIOLOGY &&
      user.role !== UserRole.HEALTH_AUTHORITY
    ) {
      throw new ForbiddenException(
        'Sự cố vi sinh phải do Cơ quan y tế (CDC / Sở Y tế) xác minh và đóng.',
      );
    }
    if (
      incident.category !== IncidentCategory.MICROBIOLOGY &&
      user.role !== UserRole.WATER_AUTHORITY &&
      user.role !== UserRole.HEALTH_AUTHORITY
    ) {
      throw new ForbiddenException('Chỉ Cơ quan quản lý cấp nước hoặc Cơ quan y tế có quyền đóng sự cố.');
    }

    if (!payload.closeBasis || payload.closeBasis.trim().length < 5) {
      throw new BadRequestException('Bắt buộc nhập căn cứ xác minh/đóng sự cố (tối thiểu 5 ký tự).');
    }

    // If verification failed => return to IN_PROGRESS (PRD Sec 5.3)
    if (!payload.approved) {
      const returned = await this.prisma.incident.update({
        where: { id },
        data: {
          workflowStatus: IncidentWorkflowStatus.IN_PROGRESS,
          events: {
            create: {
              actorId: user.id,
              action: 'Xác minh chưa đạt — trả lại bước Đang xử lý',
              fromStatus: incident.workflowStatus,
              toStatus: IncidentWorkflowStatus.IN_PROGRESS,
              note: payload.closeBasis,
            },
          },
        },
      });
      await this.auditService.log({
        user,
        action: 'REJECT_INCIDENT_VERIFICATION',
        entityType: 'Incident',
        entityId: incident.code,
        beforeJson: { workflowStatus: incident.workflowStatus },
        afterJson: { workflowStatus: IncidentWorkflowStatus.IN_PROGRESS },
        reason: payload.closeBasis,
      });
      return returned;
    }

    const now = new Date();
    const updated = await this.prisma.incident.update({
      where: { id },
      data: {
        workflowStatus: IncidentWorkflowStatus.CLOSED,
        closeBasis: payload.closeBasis,
        verificationEvidence:
          payload.verificationEvidence || incident.verificationEvidence || payload.closeBasis,
        closedById: user.id,
        closedAt: now,
        events: {
          create: {
            actorId: user.id,
            action: 'Xác minh đạt điều kiện và ĐÓNG sự cố',
            fromStatus: incident.workflowStatus,
            toStatus: IncidentWorkflowStatus.CLOSED,
            note: payload.closeBasis,
          },
        },
        notifications: {
          create: {
            level: NotificationLevel.CLOSED,
            channel: NotificationChannel.ZALO_OA,
            recipientRole: UserRole.CUSTOMER,
            recipientName: 'Các bên đã nhận cảnh báo',
            message: `[ĐÃ ĐÓNG] Sự cố ${incident.code} đã được ${user.fullName} xác minh và đóng.`,
          },
        },
      },
    });

    // PRD Sec 5.3: Physico-chemical incident closed => auto-generate 1x/month follow-up schedule for 3 months!
    let createdFollowUps = 0;
    if (incident.category === IncidentCategory.PHYSICO_CHEMICAL) {
      const existingMonthly = await this.prisma.followUpSchedule.count({
        where: { incidentId: id, type: FollowUpType.PHYSICO_MONTHLY_3M },
      });
      if (existingMonthly === 0) {
        await this.prisma.followUpSchedule.createMany({
          data: [1, 2, 3].map((m) => ({
            incidentId: id,
            utilityId: incident.utilityId,
            stationId: incident.stationId,
            type: FollowUpType.PHYSICO_MONTHLY_3M,
            title: `Lấy mẫu hậu kiểm hóa lý tháng ${m}/3 (sau đóng sự cố ${incident.code})`,
            dueDate: new Date(now.getTime() + m * 30 * 24 * 3600 * 1000),
            status: FollowUpStatus.PENDING,
          })),
        });
        createdFollowUps = 3;
      }
    }

    await this.auditService.log({
      user,
      action: 'CLOSE_INCIDENT',
      entityType: 'Incident',
      entityId: incident.code,
      beforeJson: { workflowStatus: incident.workflowStatus },
      afterJson: {
        workflowStatus: IncidentWorkflowStatus.CLOSED,
        closedBy: user.fullName,
        closeBasis: payload.closeBasis,
        followUpSchedulesCreated: createdFollowUps,
      },
      reason: payload.closeBasis,
    });

    return {
      incident: updated,
      followUpSchedulesCreated: createdFollowUps,
    };
  }

  // Citizen Complaints (K9)
  async listComplaints(user: AuthUser) {
    const scope = buildComplaintScope(user);
    return this.prisma.citizenComplaint.findMany({
      where: scope,
      include: {
        area: { select: { id: true, code: true, name: true } },
        utility: { select: { id: true, code: true, name: true } },
        linkedIncident: { select: { id: true, code: true, severity: true, workflowStatus: true } },
        handledBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async createComplaint(
    payload: {
      channel: ComplaintChannel;
      areaId?: string;
      utilityId?: string;
      reporterName: string;
      reporterPhone: string;
      address: string;
      content: string;
      linkedIncidentId?: string;
      receivedAt?: string;
    },
    user: AuthUser,
  ) {
    const areaId =
      user.role === UserRole.AREA_OFFICER && user.areaId ? user.areaId : payload.areaId;
    if (!areaId) {
      throw new BadRequestException('Cần chọn địa bàn tiếp nhận phản ánh.');
    }
    const count = await this.prisma.citizenComplaint.count();
    const code = `PA-2026-${String(count + 1).padStart(3, '0')}`;
    const receivedDate =
      payload.receivedAt && !Number.isNaN(new Date(payload.receivedAt).getTime())
        ? new Date(payload.receivedAt)
        : new Date();

    return this.prisma.citizenComplaint.create({
      data: {
        code,
        channel: payload.channel,
        areaId,
        utilityId: payload.utilityId || null,
        reporterName: payload.reporterName,
        reporterPhone: payload.reporterPhone,
        address: payload.address,
        content: payload.content,
        linkedIncidentId: payload.linkedIncidentId || null,
        status: ComplaintStatus.NEW,
        handledById: user.id,
        createdAt: receivedDate,
      },
      include: {
        area: { select: { id: true, code: true, name: true } },
        utility: { select: { id: true, code: true, name: true } },
      },
    });
  }

  async updateComplaint(
    id: string,
    payload: { status: ComplaintStatus; resolutionNote?: string; linkedIncidentId?: string },
    user: AuthUser,
  ) {
    const existing = await this.prisma.citizenComplaint.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy phản ánh người dân');
    }
    if (user.role === UserRole.AREA_OFFICER && user.areaId && existing.areaId !== user.areaId) {
      throw new ForbiddenException('Chỉ được cập nhật phản ánh trong địa bàn phụ trách.');
    }

    return this.prisma.citizenComplaint.update({
      where: { id },
      data: {
        status: payload.status,
        resolutionNote: payload.resolutionNote ?? existing.resolutionNote,
        linkedIncidentId:
          payload.linkedIncidentId !== undefined
            ? payload.linkedIncidentId
            : existing.linkedIncidentId,
        handledById: user.id,
        resolvedAt: payload.status === ComplaintStatus.RESOLVED ? new Date() : existing.resolvedAt,
      },
    });
  }

  async getAreasAndUtilities() {
    const [areas, utilities] = await Promise.all([
      this.prisma.administrativeArea.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.waterUtility.findMany({
        include: { plants: { include: { stations: true } } },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { areas, utilities };
  }
}
