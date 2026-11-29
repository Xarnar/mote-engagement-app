import { DestroyRef, Injectable, OnDestroy, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { Observable, Subscription, tap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { JoinRoom, Room, RoomExists } from '../interfaces/room.interface';
import { TokenService } from './token.service';
import { SocketService } from './socket.service';
import { NotificationsService } from './notifications.service';

@Injectable({
  providedIn: 'root',
})
export class RoomService implements OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private timeOutSubscription?: Subscription;
  private apiUrl = environment.baseUrl;

  constructor(
    private http: HttpClient,
    private tokenService: TokenService,
    private socketService: SocketService,
    private notificationsService: NotificationsService
  ) {}

  roomId: string = '';
  userId: string = '';
  private joinedRoomCode: string = '';

  ngOnDestroy(): void {
    this.clearTimeOutSubscription();
  }

  private clearTimeOutSubscription() {
    this.timeOutSubscription?.unsubscribe();
    this.timeOutSubscription = undefined;
  }

  setRoomId(roomId: string) {
    const storageKey = 'roomId';
    this.roomId = roomId;
    localStorage.setItem(storageKey, roomId);
  }

  setUserId(userId: string) {
    const storageKey = 'userId';
    this.userId = userId;
    localStorage.setItem(storageKey, userId);
  }

  joinRoom(roomCode: string, token?: string) {
    if (!roomCode) {
      return;
    }

    if (!token) {
      token = this.tokenService.getToken();
    }

    const rawSocket = this.socketService.getSocket()?.ioSocket;
    const isConnected = Boolean(rawSocket && rawSocket.connected);
    if (rawSocket && !isConnected) {
      this.joinedRoomCode = '';
      this.socketService.connect();
    }

    if (isConnected && this.joinedRoomCode === roomCode) {
      return;
    }

    const userId = this.getUserId();
    if (userId && !localStorage.getItem('userId')) {
      this.setUserId(userId);
    }

    this.joinedRoomCode = roomCode;
    this.socketService.emit<JoinRoom>('joinRoom', { roomCode, token, userId });

    if (rawSocket && !(rawSocket as any).__moteDisconnectBound) {
      (rawSocket as any).__moteDisconnectBound = true;
      rawSocket.on('disconnect', () => {
        this.joinedRoomCode = '';
      });
    }

    this.clearTimeOutSubscription();
    this.timeOutSubscription = this.socketService
      .on('timeOut')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data) => {
        console.log(`tiempo inactivo: ${data}`);
        this.notificationsService.launchNotification(
          'Llevas mucho tiempo inactivo',
          'Tu participación en la clase es importante'
        );
      });
  }

  //logout
  leaveRoom(roomCode: string, token?: string) {
    if (!token) {
      token = this.tokenService.getToken();
    }
    const userId = this.getUserId();
    this.clearTimeOutSubscription();
    this.joinedRoomCode = '';
    this.roomId = '';
    localStorage.removeItem('roomId');
    localStorage.removeItem('roomCode');
    localStorage.removeItem('PollID');
    localStorage.removeItem('pollSaved');
    localStorage.removeItem('ActiveFlashQuestion');
    this.socketService.emit<JoinRoom>('adminLeaveRoom', { roomCode, token, userId });
  }

  studentLeaveRoom(roomCode: string, token?: string) {
    if (!token) {
      token = this.tokenService.getToken();
    }
    const userId = this.getUserId();
    this.clearTimeOutSubscription();
    this.joinedRoomCode = '';
    this.socketService.emit<JoinRoom>('leaveRoom', { roomCode, token, userId });
    this.roomId = '';
    this.userId = '';
    localStorage.clear();
  }

  getRoomId(): string {
    const storageKey = 'roomId';
    const roomId = localStorage.getItem(storageKey) || this.roomId;
    return roomId || '';
  }

  getUserId(): string {
    const storageKey = 'userId';
    const storedUserId = localStorage.getItem(storageKey) || this.userId;
    if (storedUserId) {
      return storedUserId;
    }
    const decoded = this.tokenService.decodeToken();
    return decoded?.uuid || decoded?.uid || '';
  }

  getRoomCode(): string | undefined {
    const storageKey = 'roomCode';
    const roomCode = localStorage.getItem(storageKey) || '';
    return roomCode;
  }

  logout() {
    this.clearTimeOutSubscription();
    this.tokenService.removeToken();
    this.tokenService.removeRefreshToken();
  }

  getAllRooms(): Observable<Room[]> {
    return this.http.get<Room[]>(`${this.apiUrl}/room`);
  }

  getRoomDetails(roomCode: string): Observable<Room> {
    return this.http.get<Room>(`${this.apiUrl}/room/${roomCode}`);
  }

  createRoom(name: string): Observable<Room> {
    return this.http.post<Room>(`${this.apiUrl}/room`, { name }).pipe(
      tap((response) => {
        this.setRoomId(response._id);
        this.setRoomCode(response.code);
      })
    );
  }

  setRoomCode(roomCode: string) {
    const storageKey = 'roomCode';
    localStorage.setItem(storageKey, roomCode);
  }

  updateRoom(id: string, changes: any): Observable<Room> {
    return this.http.put<Room>(`${this.apiUrl}/room/${id}`, changes);
  }

  patchRoom(id: string, newName: string): Observable<Room> {
    return this.http.patch<Room>(`${this.apiUrl}/room/${id}`, { name: newName });
  }

  checkRoomExists(roomCode: string, rol: string): Observable<RoomExists> {
    const headers = {
      rol: rol,
    };
    return this.http
      .get<RoomExists>(`${this.apiUrl}/room/${roomCode}/exists`, { headers })
      .pipe(
        tap((response) => {
          if (response.ok) {
            this.tokenService.saveToken(response.token);
            this.setRoomId(response.roomId);
            this.setUserId(response.userId);
            this.setRoomCode(roomCode);
          }
        })
      );
  }

  isRoomCreated(): boolean {
    const roomId = localStorage.getItem('roomId');
    return !!roomId;
  }

  deleteRoom(roomCode: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/room/${roomCode}`);
  }
}
