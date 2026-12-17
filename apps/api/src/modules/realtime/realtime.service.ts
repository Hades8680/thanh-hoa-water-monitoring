import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';

export type RealtimeTopic =
  | 'INCIDENTS'
  | 'COMPLAINTS'
  | 'REPORTS'
  | 'DEVICES'
  | 'STATIONS'
  | 'AUDIT'
  | 'INGEST'
  | 'PING';

export interface RealtimePayload {
  type: RealtimeTopic;
  path?: string;
  at: string;
}

@Injectable()
export class RealtimeService {
  private readonly subject = new Subject<RealtimePayload>();

  get stream$(): Observable<RealtimePayload> {
    return this.subject.asObservable();
  }

  emit(type: RealtimeTopic, path?: string) {
    this.subject.next({
      type,
      path,
      at: new Date().toISOString(),
    });
  }
}
