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

export type NotificationTone = 'DANGER' | 'WARNING' | 'SUCCESS' | 'INFO';

export interface RealtimePayload {
  id: string;
  type: RealtimeTopic;
  title?: string;
  message?: string;
  tone?: NotificationTone;
  href?: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  utilityId?: string | null;
  areaId?: string | null;
  path?: string;
  silent?: boolean;
  at: string;
}

@Injectable()
export class RealtimeService {
  private readonly subject = new Subject<RealtimePayload>();
  private seq = 0;

  get stream$(): Observable<RealtimePayload> {
    return this.subject.asObservable();
  }

  emit(
    input:
      | RealtimeTopic
      | (Omit<RealtimePayload, 'id' | 'at'> & { at?: string }),
    path?: string,
  ) {
    this.seq += 1;
    const now = new Date().toISOString();
    const id = `rt-${Date.now()}-${this.seq}`;

    if (typeof input === 'string') {
      this.subject.next({
        id,
        type: input,
        path,
        silent: true,
        at: now,
      });
      return;
    }

    this.subject.next({
      id,
      at: input.at ?? now,
      ...input,
    });
  }
}
