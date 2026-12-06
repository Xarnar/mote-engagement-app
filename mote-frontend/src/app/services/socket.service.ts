import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Socket } from 'ngx-socket-io';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { JoinRoom } from '../interfaces/room.interface';
import {
  EndSessionPayload,
  OpenQuickPollEvent,
  QuickPollProgressEvent,
  SegmentChangedEvent,
  SegmentTransitionPayload,
  SessionEndedEvent,
  SubmitQuickPollPayload,
  TriggerQuickPollPayload,
} from '../interfaces/mote2.interface';

@Injectable({
  providedIn: 'root',
})
export class SocketService {
  private readonly destroyRef = inject(DestroyRef);

  constructor(private socket: Socket) {
    this.onSuccess()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {});
    this.onError()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {});
  }

  connect() {
    this.socket.connect();
  }

  disconnect() {
    this.socket.disconnect();
  }

  getSocket(): Socket {
    return this.socket;
  }

  emit<T>(event: string, data: T, callback?: {}) {
    return this.socket.emit(event, data, callback);
  }

  joinRoom(payload: JoinRoom) {
    return this.emit<JoinRoom>('joinRoom', payload);
  }

  startSegment(payload: SegmentTransitionPayload) {
    return this.emit<SegmentTransitionPayload>('startSegment', payload);
  }

  nextSegment(payload: SegmentTransitionPayload) {
    return this.emit<SegmentTransitionPayload>('nextSegment', payload);
  }

  triggerQuickPoll(payload: TriggerQuickPollPayload) {
    return this.emit<TriggerQuickPollPayload>('triggerQuickPoll', payload);
  }

  submitQuickPoll(payload: SubmitQuickPollPayload) {
    return this.emit<SubmitQuickPollPayload>('submitQuickPoll', payload);
  }

  endSession(payload: EndSessionPayload) {
    return this.emit<EndSessionPayload>('endSession', payload);
  }

  onSegmentChanged(): Observable<SegmentChangedEvent> {
    return this.on<SegmentChangedEvent>('segmentChanged');
  }

  onOpenQuickPoll(): Observable<OpenQuickPollEvent> {
    return this.on<OpenQuickPollEvent>('openQuickPoll');
  }

  onQuickPollProgress(): Observable<QuickPollProgressEvent> {
    return this.on<QuickPollProgressEvent>('quickPollProgress');
  }

  onSessionEnded(): Observable<SessionEndedEvent> {
    return this.on<SessionEndedEvent>('sessionEnded');
  }

  onUnauthorized(): Observable<string> {
    return this.on<string>('unauthorized');
  }

  onError(): Observable<string> {
    return this.on<string>('error');
  }

  onSuccess(): Observable<string> {
    return this.on<string>('success');
  }

  on<T>(event: string): Observable<T> {
    return this.socket.fromEvent<T>(event).pipe(map((data: T) => data as T));
  }
}
