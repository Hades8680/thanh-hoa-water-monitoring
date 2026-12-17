import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/types/auth-user';

export interface CreateAuditInput {
  user?: AuthUser | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  reason?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(input: CreateAuditInput) {
    return this.prisma.auditLog.create({
      data: {
        userId: input.user?.id ?? null,
        userRole: input.user?.role ?? 'SYSTEM',
        userName: input.user?.fullName ?? 'Hệ thống tự động',
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        beforeJson: (input.beforeJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        afterJson: (input.afterJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        reason: input.reason ?? null,
      },
    });
  }

  async findLogs(params: { action?: string; limit?: number }) {
    return this.prisma.auditLog.findMany({
      where: params.action ? { action: params.action } : undefined,
      orderBy: { createdAt: 'desc' },
      take: Math.min(params.limit ?? 100, 300),
    });
  }

  async getParameterConfigs() {
    const items = await this.prisma.parameterConfig.findMany();
    return items.sort((a, b) => a.name.localeCompare(b.name, 'vi', { sensitivity: 'base' }));
  }

  async updateParameterConfig(
    code: string,
    payload: {
      minValue?: number | null;
      maxValue?: number | null;
      thresholdDisplay?: string;
      wqciWeight?: number;
      deviceErrorMargin?: number | null;
      reason: string;
    },
    user: AuthUser,
  ) {
    const before = await this.prisma.parameterConfig.findUniqueOrThrow({ where: { code } });
    const updated = await this.prisma.parameterConfig.update({
      where: { code },
      data: {
        minValue: payload.minValue !== undefined ? payload.minValue : before.minValue,
        maxValue: payload.maxValue !== undefined ? payload.maxValue : before.maxValue,
        thresholdDisplay: payload.thresholdDisplay ?? before.thresholdDisplay,
        wqciWeight: payload.wqciWeight ?? before.wqciWeight,
        deviceErrorMargin:
          payload.deviceErrorMargin !== undefined
            ? payload.deviceErrorMargin
            : before.deviceErrorMargin,
      },
    });

    await this.log({
      user,
      action: 'UPDATE_THRESHOLD',
      entityType: 'ParameterConfig',
      entityId: code,
      beforeJson: before,
      afterJson: updated,
      reason: payload.reason || 'Cập nhật cấu hình ngưỡng quy chuẩn',
    });

    return updated;
  }
}
