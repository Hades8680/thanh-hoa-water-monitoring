import { Injectable, NotFoundException } from '@nestjs/common';
import { DeviceStatus, MaintenanceStatus, MaintenanceType } from '@prisma/client';
import { AuthUser } from '../../common/types/auth-user';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getOverviewAndList() {
    const now = Date.now();
    const devices = await this.prisma.device.findMany({
      include: {
        station: {
          include: {
            area: true,
            plant: { include: { utility: { select: { id: true, code: true, name: true } } } },
          },
        },
        maintenanceTickets: {
          where: { status: { not: MaintenanceStatus.RESOLVED } },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { serialNumber: 'asc' },
    });

    const mapped = devices.map((d) => {
      const daysUntilCal = Math.ceil(
        (d.calibrationExpiresAt.getTime() - now) / (24 * 3600 * 1000),
      );
      const calibrationStatus: 'EXPIRED' | 'EXPIRING_30D' | 'VALID' =
        daysUntilCal < 0 ? 'EXPIRED' : daysUntilCal <= 30 ? 'EXPIRING_30D' : 'VALID';

      const minsSinceHeartbeat = d.lastHeartbeatAt
        ? Math.floor((now - d.lastHeartbeatAt.getTime()) / 60000)
        : null;

      return {
        ...d,
        daysUntilCalibration: daysUntilCal,
        calibrationStatus,
        minsSinceHeartbeat,
        openTicketCount: d.maintenanceTickets.length,
      };
    });

    const activeDevices = mapped.filter((d) => d.status === DeviceStatus.ACTIVE);
    const signalLossDevices = mapped.filter((d) => d.status === DeviceStatus.SIGNAL_LOSS);
    const maintenanceDevices = mapped.filter((d) => d.status === DeviceStatus.MAINTENANCE);

    const legalDevices = mapped.filter((d) => d.isLegalDevice);
    const validLegalDevices = legalDevices.filter((d) => d.calibrationStatus !== 'EXPIRED');
    const k6LegalPercent =
      legalDevices.length > 0
        ? Number(((validLegalDevices.length / legalDevices.length) * 100).toFixed(1))
        : 100;

    const validAllCal = mapped.filter((d) => d.calibrationStatus !== 'EXPIRED').length;
    const k6AllPercent =
      mapped.length > 0 ? Number(((validAllCal / mapped.length) * 100).toFixed(1)) : 100;

    const commissioned = mapped.filter((d) => d.station.status !== 'NO_DATA');
    const k5AvgUptime =
      commissioned.length > 0
        ? Number(
            (
              commissioned.reduce((s, d) => s + d.uptimePercent30d, 0) / commissioned.length
            ).toFixed(1),
          )
        : null;

    const expiring30dCount = mapped.filter((d) => d.calibrationStatus === 'EXPIRING_30D').length;
    const expiredCount = mapped.filter((d) => d.calibrationStatus === 'EXPIRED').length;

    return {
      updatedAt: new Date().toISOString(),
      summary: {
        totalDevices: mapped.length,
        activeCount: activeDevices.length,
        signalLossCount: signalLossDevices.length,
        maintenanceCount: maintenanceDevices.length,
        k5AvgUptime,
        k6LegalPercent,
        k6LegalStatus: k6LegalPercent < 100 ? 'RED' : 'GREEN',
        k6AllPercent,
        expiring30dCount,
        expiredCount,
      },
      devices: mapped,
    };
  }

  async listTickets() {
    return this.prisma.maintenanceTicket.findMany({
      include: {
        device: { select: { id: true, serialNumber: true, name: true } },
        station: { select: { id: true, code: true, name: true } },
        assignedTo: { select: { id: true, fullName: true, role: true } },
        createdBy: { select: { id: true, fullName: true, role: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async createTicket(
    payload: {
      deviceId: string;
      type: MaintenanceType;
      title: string;
      description: string;
      downtimeReason?: string;
    },
    user: AuthUser,
  ) {
    const device = await this.prisma.device.findUnique({ where: { id: payload.deviceId } });
    if (!device) {
      throw new NotFoundException('Không tìm thấy thiết bị');
    }

    const count = await this.prisma.maintenanceTicket.count();
    const code = `BT-2026-${String(count + 1).padStart(3, '0')}`;

    const ticket = await this.prisma.maintenanceTicket.create({
      data: {
        code,
        deviceId: device.id,
        stationId: device.stationId,
        type: payload.type,
        status: MaintenanceStatus.OPEN,
        title: payload.title,
        description: payload.description,
        downtimeReason: payload.downtimeReason ?? null,
        assignedToId: user.id,
        createdById: user.id,
      },
      include: {
        device: { select: { id: true, serialNumber: true, name: true } },
        station: { select: { id: true, code: true, name: true } },
      },
    });

    if (payload.downtimeReason) {
      await this.prisma.device.update({
        where: { id: device.id },
        data: { lastSignalLossReason: payload.downtimeReason },
      });
    }

    await this.auditService.log({
      user,
      action: 'CREATE_MAINTENANCE_TICKET',
      entityType: 'MaintenanceTicket',
      entityId: ticket.code,
      afterJson: ticket,
      reason: payload.title,
    });

    return ticket;
  }

  async updateTicket(
    id: string,
    payload: { status?: MaintenanceStatus; downtimeReason?: string; description?: string },
    user: AuthUser,
  ) {
    const before = await this.prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!before) {
      throw new NotFoundException('Không tìm thấy ticket bảo trì');
    }

    const updated = await this.prisma.maintenanceTicket.update({
      where: { id },
      data: {
        status: payload.status ?? before.status,
        downtimeReason:
          payload.downtimeReason !== undefined ? payload.downtimeReason : before.downtimeReason,
        description: payload.description ?? before.description,
        resolvedAt:
          payload.status === MaintenanceStatus.RESOLVED ? new Date() : before.resolvedAt,
      },
    });

    if (payload.status === MaintenanceStatus.RESOLVED) {
      await this.prisma.device.update({
        where: { id: before.deviceId },
        data: { status: DeviceStatus.ACTIVE, lastHeartbeatAt: new Date() },
      });
    }

    await this.auditService.log({
      user,
      action: 'UPDATE_MAINTENANCE_TICKET',
      entityType: 'MaintenanceTicket',
      entityId: before.code,
      beforeJson: { status: before.status },
      afterJson: { status: updated.status },
      reason: payload.downtimeReason || 'Cập nhật tiến độ ticket bảo trì',
    });

    return updated;
  }

  async renewCalibration(
    deviceId: string,
    payload: { calibrationDate: string; calibrationExpiresAt: string; note?: string },
    user: AuthUser,
  ) {
    const before = await this.prisma.device.findUnique({ where: { id: deviceId } });
    if (!before) {
      throw new NotFoundException('Không tìm thấy thiết bị');
    }

    const updated = await this.prisma.device.update({
      where: { id: deviceId },
      data: {
        calibrationDate: new Date(payload.calibrationDate),
        calibrationExpiresAt: new Date(payload.calibrationExpiresAt),
      },
    });

    await this.auditService.log({
      user,
      action: 'RENEW_CALIBRATION',
      entityType: 'Device',
      entityId: before.serialNumber,
      beforeJson: { calibrationExpiresAt: before.calibrationExpiresAt },
      afterJson: { calibrationExpiresAt: updated.calibrationExpiresAt },
      reason: payload.note || 'Gia hạn chứng nhận hiệu chuẩn/kiểm định thiết bị',
    });

    return updated;
  }
}
