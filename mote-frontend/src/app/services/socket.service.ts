import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Socket } from 'ngx-socket-io';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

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
