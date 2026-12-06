import { DestroyRef, Injectable, OnDestroy, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { Observable, Subscription, tap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { JoinRoom, Room, RoomExists } from '../interfaces/room.interface';
import { StudentModality } from '../interfaces/mote2.interface';
import { TokenService } from './token.service';

const STUDENT_MODALITY_SESSION_KEY = 'mote2_student_modality';
const VALID_STUDENT_MODALITIES: readonly StudentModality[] = [
  'aula',
  'distancia',
  'no_especificado',
];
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
  private joinedModality: StudentModality | undefined = undefined;
  private inMemoryModality: StudentModality | null = null;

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

  setStudentModality(modality: StudentModality): void {
    if (!VALID_STUDENT_MODALITIES.includes(modality)) {
      return;
    }
    this.inMemoryModality = modality;
    try {
      sessionStorage.setItem(STUDENT_MODALITY_SESSION_KEY, modality);
    } catch {
      // sessionStorage may be unavailable in restricted contexts; keep in-memory copy
    }
  }

  getStudentModality(): StudentModality | null {
    if (this.inMemoryModality) {
      return this.inMemoryModality;
    }
    try {
      const stored = sessionStorage.getItem(
        STUDENT_MODALITY_SESSION_KEY
      ) as StudentModality | null;
      if (stored && VALID_STUDENT_MODALITIES.includes(stored)) {
        this.inMemoryModality = stored;
        return stored;
      }
    } catch {
      return null;
    }
    return null;
  }

  clearStudentModality(): void {
    this.inMemoryModality = null;
    try {
      sessionStorage.removeItem(STUDENT_MODALITY_SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  }

  joinRoom(roomCode: string, token?: string, modality?: StudentModality) {
    if (!roomCode) {
      return;
    }

    if (!token) {
      token = this.tokenService.getToken();
    }

    if (modality && VALID_STUDENT_MODALITIES.includes(modality)) {
      this.setStudentModality(modality);
    }

    const effectiveModality =
      modality ?? this.getStudentModality() ?? undefined;

    const rawSocket = this.socketService.getSocket()?.ioSocket;
    const isConnected = Boolean(rawSocket && rawSocket.connected);
    if (rawSocket && !isConnected) {
      this.joinedRoomCode = '';
      this.joinedModality = undefined;
      this.socketService.connect();
    }

    if (
      isConnected &&
      this.joinedRoomCode === roomCode &&
      this.joinedModality === effectiveModality
    ) {
      return;
    }

    const userId = this.getUserId();
    if (userId && !localStorage.getItem('userId')) {
      this.setUserId(userId);
    }

    this.joinedRoomCode = roomCode;
    this.joinedModality = effectiveModality;
    const joinPayload: JoinRoom = effectiveModality
      ? { roomCode, token, userId, modality: effectiveModality }
      : { roomCode, token, userId };
    this.socketService.emit<JoinRoom>('joinRoom', joinPayload);

    if (rawSocket && !(rawSocket as any).__moteDisconnectBound) {
      (rawSocket as any).__moteDisconnectBound = true;
      rawSocket.on('disconnect', () => {
        this.joinedRoomCode = '';
        this.joinedModality = undefined;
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

  clearAdminRoomState(): void {
    this.clearTimeOutSubscription();
    this.joinedRoomCode = '';
    this.joinedModality = undefined;
    this.roomId = '';
    localStorage.removeItem('roomId');
    localStorage.removeItem('roomCode');
    localStorage.removeItem('PollID');
    localStorage.removeItem('pollSaved');
    localStorage.removeItem('ActiveFlashQuestion');
  }

  clearStudentSession(): void {
    this.clearTimeOutSubscription();
    this.joinedRoomCode = '';
    this.joinedModality = undefined;
    this.roomId = '';
    this.userId = '';
    this.clearStudentModality();
    this.tokenService.removeToken();
    localStorage.clear();
  }

  //logout
  leaveRoom(roomCode: string, token?: string) {
    if (!token) {
      token = this.tokenService.getToken();
    }
    const userId = this.getUserId();
    this.clearAdminRoomState();
    this.socketService.emit<JoinRoom>('adminLeaveRoom', { roomCode, token, userId });
  }

  studentLeaveRoom(roomCode: string, token?: string) {
    if (!token) {
      token = this.tokenService.getToken();
    }
    const userId = this.getUserId();
    this.clearTimeOutSubscription();
    this.joinedRoomCode = '';
    this.joinedModality = undefined;
    this.socketService.emit<JoinRoom>('leaveRoom', { roomCode, token, userId });
    this.roomId = '';
    this.userId = '';
    this.clearStudentModality();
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
