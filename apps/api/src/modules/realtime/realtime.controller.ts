import {
  Controller,
  MessageEvent,
  Query,
  Res,
  Sse,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Response } from 'express';
import { Observable, filter, interval, map, merge, of } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimePayload, RealtimeService } from './realtime.service';

@ApiTags('Realtime Sync (SSE)')
@Controller('realtime')
export class RealtimeController {
  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  private canReceive(
    user: { role: UserRole; utilityId: string | null; areaId: string | null },
    ev: RealtimePayload,
  ): boolean {
    // Device management notifications are hidden from Utility and Area Officer per RBAC
    if (
      ev.type === 'DEVICES' &&
      (user.role === UserRole.UTILITY || user.role === UserRole.AREA_OFFICER)
    ) {
      return false;
    }
    if (user.role === UserRole.UTILITY && user.utilityId) {
      if (ev.utilityId && ev.utilityId !== user.utilityId) return false;
    }
    if (user.role === UserRole.AREA_OFFICER && user.areaId) {
      if (ev.areaId && ev.areaId !== user.areaId) return false;
    }
    return true;
  }

  @Sse('events')
  async streamEvents(
    @Query('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Observable<MessageEvent>> {
    if (!token) {
      throw new UnauthorizedException('Thiếu token xác thực luồng thời gian thực');
    }

    let sub: string;
    try {
      const payload = this.jwtService.verify<{ sub: string }>(token);
      sub = payload.sub;
    } catch {
      throw new UnauthorizedException('Token không hợp lệ hoặc đã hết hạn');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: sub },
      select: { id: true, role: true, utilityId: true, areaId: true, isActive: true },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Tài khoản không hợp lệ');
    }

    // Prevent reverse proxies (Render / Nginx) from buffering SSE frames
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Cache-Control', 'no-cache, no-transform');

    const initial$ = of<MessageEvent>({
      data: { id: 'ping-init', type: 'PING', silent: true, at: new Date().toISOString() },
    });

    const heartbeat$ = interval(25_000).pipe(
      map(
        (): MessageEvent => ({
          data: { id: `ping-${Date.now()}`, type: 'PING', silent: true, at: new Date().toISOString() },
        }),
      ),
    );

    const updates$ = this.realtimeService.stream$.pipe(
      filter((ev) => this.canReceive(user, ev)),
      map((payload): MessageEvent => ({ data: payload })),
    );

    return merge(initial$, updates$, heartbeat$);
  }
}
