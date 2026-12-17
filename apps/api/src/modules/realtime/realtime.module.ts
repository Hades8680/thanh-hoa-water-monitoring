import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { RealtimeController } from './realtime.controller';
import { RealtimeBroadcastInterceptor } from './realtime.interceptor';
import { RealtimeService } from './realtime.service';

@Global()
@Module({
  imports: [AuthModule],
  controllers: [RealtimeController],
  providers: [
    RealtimeService,
    {
      provide: APP_INTERCEPTOR,
      useClass: RealtimeBroadcastInterceptor,
    },
  ],
  exports: [RealtimeService],
})
export class RealtimeModule {}
