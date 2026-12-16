import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ROLE_META_MAP, UserRole as SharedUserRole } from '@water/shared';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  private buildAuthResponse(user: {
    id: string;
    email: string;
    fullName: string;
    title: string;
    role: UserRole;
    utilityId: string | null;
    areaId: string | null;
    utility?: { id: string; code: string; name: string } | null;
    area?: { id: string; code: string; name: string } | null;
  }) {
    const accessToken = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    const roleMeta = ROLE_META_MAP[user.role as unknown as SharedUserRole];
    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        title: user.title,
        role: user.role,
        utilityId: user.utilityId,
        utilityName: user.utility?.name ?? null,
        areaId: user.areaId,
        areaName: user.area?.name ?? null,
        roleMeta,
      },
    };
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: {
        utility: { select: { id: true, code: true, name: true } },
        area: { select: { id: true, code: true, name: true } },
      },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }
    return this.buildAuthResponse(user);
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        utility: { select: { id: true, code: true, name: true } },
        area: { select: { id: true, code: true, name: true } },
      },
    });
    const roleMeta = ROLE_META_MAP[user.role as unknown as SharedUserRole];
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      title: user.title,
      role: user.role,
      utilityId: user.utilityId,
      utilityName: user.utility?.name ?? null,
      areaId: user.areaId,
      areaName: user.area?.name ?? null,
      roleMeta,
    };
  }

  async listDemoAccounts() {
    if (process.env.DEMO_MODE !== 'true') {
      return [];
    }
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      include: {
        utility: { select: { id: true, code: true, name: true } },
        area: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      title: u.title,
      role: u.role,
      utilityName: u.utility?.name ?? null,
      areaName: u.area?.name ?? null,
      roleMeta: ROLE_META_MAP[u.role as unknown as SharedUserRole],
    }));
  }

  async demoSwitch(roleOrUserId: { role?: UserRole; userId?: string }) {
    if (process.env.DEMO_MODE !== 'true') {
      throw new ForbiddenException('Tính năng chuyển vai trò nhanh đã bị tắt trên môi trường chính thức.');
    }
    const user = await this.prisma.user.findFirst({
      where: roleOrUserId.userId
        ? { id: roleOrUserId.userId, isActive: true }
        : { role: roleOrUserId.role, isActive: true },
      include: {
        utility: { select: { id: true, code: true, name: true } },
        area: { select: { id: true, code: true, name: true } },
      },
    });
    if (!user) {
      throw new UnauthorizedException('Không tìm thấy tài khoản demo tương ứng');
    }
    return this.buildAuthResponse(user);
  }
}
