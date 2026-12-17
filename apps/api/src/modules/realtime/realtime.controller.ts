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
import type { Response } from 'express';
import { Observable, interval, map, merge, of } from 'rxjs';
import { RealtimeService } from './realtime.service';

@ApiTags('Realtime Sync (SSE)')
@Controller('realtime')
export class RealtimeController {
  constructor(
    private readonly realtimeService: RealtimeService,
    private readonly jwtService: JwtService,
  ) {}

  @Sse('events')
  streamEvents(
    @Query('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ): Observable<MessageEvent> {
    if (!token) {
      throw new UnauthorizedException('Thiếu token xác thực luồng thời gian thực');
    }
    try {
      this.jwtService.verify(token);
    } catch {
      throw new UnauthorizedException('Token không hợp lệ hoặc đã hết hạn');
    }

    // Prevent reverse proxies (Render / Nginx) from buffering SSE frames
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Cache-Control', 'no-cache, no-transform');

    const initial$ = of<MessageEvent>({
      data: { type: 'PING', at: new Date().toISOString() },
    });

    const heartbeat$ = interval(25_000).pipe(
      map(
        (): MessageEvent => ({
          data: { type: 'PING', at: new Date().toISOString() },
        }),
      ),
    );

    const updates$ = this.realtimeService.stream$.pipe(
      map((payload): MessageEvent => ({ data: payload })),
    );

    return merge(initial$, updates$, heartbeat$);
  }
}
