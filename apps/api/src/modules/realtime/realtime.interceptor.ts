import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { RealtimeService, RealtimeTopic } from './realtime.service';

const MUTATION_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function resolveTopic(url: string): RealtimeTopic | null {
  if (url.includes('/auth/')) return null;
  if (url.includes('/complaints')) return 'COMPLAINTS';
  if (url.includes('/incidents')) return 'INCIDENTS';
  if (url.includes('/devices')) return 'DEVICES';
  if (url.includes('/stations')) return 'STATIONS';
  if (url.includes('/reports')) return 'REPORTS';
  if (url.includes('/audit')) return 'AUDIT';
  if (url.includes('/ingest')) return 'INGEST';
  return 'INCIDENTS';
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
    const url: string = req?.originalUrl || req?.url || '';

    if (!MUTATION_METHODS.has(method)) {
      return next.handle();
    }

    const topic = resolveTopic(url);
    if (!topic) {
      return next.handle();
    }

    return next.handle().pipe(
      tap(() => {
        this.realtimeService.emit(topic, url.split('?')[0]);
      }),
    );
  }
}
